import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { SessionSnapshot } from '@ruleta/shared';
import { reduce, type EngineEvent, type GameAction } from '../game/engine';
import { createCryptoRng } from '../game/rng';
import type { GameState } from '../game/types';
import { HttpError } from '../http/errors';
import { prisma } from '../lib/prisma';
import { emitGameEvent, emitSnapshot } from '../realtime/hub';
import {
  buildSnapshotById,
  sessionInclude,
  toGameState,
} from './gameSnapshot';

type TransactionClient = Prisma.TransactionClient;

const ANIMATION_EVENTS = new Set([
  'wheel:result',
  'challenge:assigned',
  'challenge:reassigned',
]);

const ANIMATION_DURATION_MS = 5000;

function decorateEvents(events: EngineEvent[], version: number): EngineEvent[] {
  const startedAt = new Date().toISOString();

  return events.map((event) => {
    if (!ANIMATION_EVENTS.has(event.type)) {
      return event;
    }

    return {
      ...event,
      payload: {
        ...event.payload,
        startedAt,
        animationDuration: ANIMATION_DURATION_MS,
        sessionVersion: version,
      },
    };
  });
}

async function persistGameState(
  tx: TransactionClient,
  previous: GameState,
  next: GameState,
  events: EngineEvent[],
): Promise<void> {
  const now = new Date();
  const sessionData: Prisma.SessionUpdateInput = {
    status: next.session.status,
    phase: next.session.phase,
    version: next.session.version,
    currentTurnActivationId: next.session.currentTurnActivationId,
    selectedParticipantId: next.session.selectedParticipantId,
    activeChallengeAssignmentId: next.session.activeChallengeAssignmentId,
    currentRound: next.session.currentRound,
    roundEligibleIdsJson:
      next.session.roundEligibleIds === null
        ? null
        : JSON.stringify(next.session.roundEligibleIds),
  };

  if (next.session.status === 'PLAYING' && previous.session.status === 'READY') {
    sessionData.startedAt = now;
  }

  if (
    next.session.status === 'FINISHED' &&
    previous.session.status !== 'FINISHED'
  ) {
    sessionData.finishedAt = now;
  }

  await tx.session.update({
    where: { id: next.session.id },
    data: sessionData,
  });

  const previousTurnIds = new Set(previous.turns.map((turn) => turn.id));
  for (const turn of next.turns) {
    if (!previousTurnIds.has(turn.id)) {
      await tx.turn.create({
        data: {
          id: turn.id,
          sessionId: next.session.id,
          participantId: turn.participantId,
          turnNumber: turn.turnNumber,
        },
      });
    }
  }

  const previousActivations = new Map(
    previous.activations.map((activation) => [activation.id, activation]),
  );

  for (const activation of next.activations) {
    const before = previousActivations.get(activation.id);
    if (!before) {
      await tx.turnActivation.create({
        data: {
          id: activation.id,
          turnId: activation.turnId,
          activationNumber: activation.activationNumber,
          roundNumber: activation.roundNumber,
          status: activation.status,
          startedAt: now,
          completedAt: activation.status === 'ACTIVE' ? null : now,
        },
      });
    } else if (before.status !== activation.status) {
      await tx.turnActivation.update({
        where: { id: activation.id },
        data: {
          status: activation.status,
          completedAt: activation.status === 'ACTIVE' ? null : now,
        },
      });
    }
  }

  const previousAssignments = new Map(
    previous.assignments.map((assignment) => [assignment.id, assignment]),
  );

  for (const assignment of next.assignments) {
    const before = previousAssignments.get(assignment.id);
    const voterIdsJson =
      assignment.voterIds === null ? null : JSON.stringify(assignment.voterIds);

    if (!before) {
      await tx.challengeAssignment.create({
        data: {
          id: assignment.id,
          sessionId: next.session.id,
          turnActivationId: assignment.turnActivationId,
          participantId: assignment.participantId,
          challengeId: assignment.challengeId,
          status: assignment.status,
          score: assignment.score,
          votesCount: assignment.votesCount,
          voterIdsJson,
          cancelReason: assignment.cancelReason,
          cancelledAt: assignment.status === 'ANNULLED' ? now : null,
          assignedAt: now,
          completedAt: assignment.status === 'ASSIGNED' ? null : now,
        },
      });
    } else {
      const changed =
        before.status !== assignment.status ||
        before.score !== assignment.score ||
        before.votesCount !== assignment.votesCount ||
        before.cancelReason !== assignment.cancelReason ||
        JSON.stringify(before.voterIds) !== JSON.stringify(assignment.voterIds);

      if (changed) {
        const data: Prisma.ChallengeAssignmentUpdateInput = {
          status: assignment.status,
          score: assignment.score,
          votesCount: assignment.votesCount,
          voterIdsJson,
          cancelReason: assignment.cancelReason,
          completedAt: assignment.status === 'ASSIGNED' ? null : now,
        };

        if (
          assignment.status === 'ANNULLED' &&
          before.status !== 'ANNULLED'
        ) {
          data.cancelledAt = now;
        }

        await tx.challengeAssignment.update({
          where: { id: assignment.id },
          data,
        });
      }
    }
  }

  const previousVotes = new Set(
    previous.votes.map(
      (vote) => `${vote.assignmentId}:${vote.voterParticipantId}`,
    ),
  );

  for (const vote of next.votes) {
    const key = `${vote.assignmentId}:${vote.voterParticipantId}`;
    if (previousVotes.has(key)) {
      continue;
    }

    await tx.vote.create({
      data: {
        sessionId: next.session.id,
        assignmentId: vote.assignmentId,
        voterParticipantId: vote.voterParticipantId,
        score: vote.score,
      },
    });
  }

  for (const event of events) {
    const participantId =
      typeof event.payload.participantId === 'string'
        ? event.payload.participantId
        : null;

    await tx.gameEvent.create({
      data: {
        sessionId: next.session.id,
        participantId,
        eventType: event.type,
        eventData: JSON.stringify(event.payload),
      },
    });
  }
}

async function applyGameAction(
  sessionId: string,
  operationId: string,
  operationType: string,
  action: GameAction,
): Promise<{ snapshot: SessionSnapshot; events: EngineEvent[] }> {
  let events: EngineEvent[] = [];

  await prisma.$transaction(async (tx) => {
    try {
      await tx.gameOperation.create({
        data: {
          sessionId,
          operationId,
          type: operationType,
          status: 'PROCESSING',
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new HttpError(
          409,
          'DUPLICATE_OPERATION',
          'La acción ya fue procesada.',
        );
      }
      throw error;
    }

    const record = await tx.session.findUnique({
      where: { id: sessionId },
      include: sessionInclude,
    });

    if (!record) {
      throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
    }

    const previous = toGameState(record);
    const result = reduce(previous, action, {
      newId: () => randomUUID(),
      rng: createCryptoRng(),
    });

    events = decorateEvents(result.events, result.state.session.version);

    await persistGameState(tx, previous, result.state, events);

    await tx.gameOperation.update({
      where: {
        sessionId_operationId: { sessionId, operationId },
      },
      data: {
        status: 'COMPLETED',
        result: JSON.stringify(events),
      },
    });
  });

  const snapshot = await buildSnapshotById(sessionId);

  for (const event of events) {
    emitGameEvent(sessionId, event);
  }
  emitSnapshot(sessionId, snapshot);

  return { snapshot, events };
}

function requireOperationId(operationId: string): string {
  const normalized = operationId.trim();
  if (!normalized) {
    throw new HttpError(
      400,
      'INVALID_OPERATION',
      'La operación requiere un identificador.',
    );
  }
  return normalized;
}

export async function startGame(
  sessionId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'START_GAME',
    { type: 'START_GAME' },
  );
}

export async function spinParticipants(
  sessionId: string,
  participantId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'SPIN_PARTICIPANTS',
    { type: 'SPIN_PARTICIPANTS', actorId: participantId },
  );
}

export async function spinChallenge(
  sessionId: string,
  participantId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'SPIN_CHALLENGE',
    { type: 'SPIN_CHALLENGE', actorId: participantId },
  );
}

export async function resolveChallenge(
  sessionId: string,
  assignmentId: string,
  resolution: 'COMPLETED' | 'SKIPPED' | 'REASSIGN',
  operationId: string,
  challengeId?: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'RESOLVE_CHALLENGE',
    {
      type: 'RESOLVE_CHALLENGE',
      assignmentId,
      resolution,
      challengeId,
    },
  );
}

export async function pauseGame(
  sessionId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'PAUSE_GAME',
    { type: 'PAUSE' },
  );
}

export async function resumeGame(
  sessionId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'RESUME_GAME',
    { type: 'RESUME' },
  );
}

export async function finishGame(
  sessionId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'FINISH_GAME',
    { type: 'FINISH' },
  );
}

export async function submitVote(
  sessionId: string,
  voterId: string,
  score: number,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'SUBMIT_VOTE',
    { type: 'VOTE_SUBMIT', voterId, score },
  );
}

export async function closeVoting(
  sessionId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'CLOSE_VOTING',
    { type: 'CLOSE_VOTING' },
  );
}

export async function annulParticipation(
  sessionId: string,
  reason: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  return applyGameAction(
    sessionId,
    requireOperationId(operationId),
    'CANCEL_PARTICIPATION',
    { type: 'CANCEL_PARTICIPATION', reason },
  );
}

/**
 * Prepara un nuevo juego en la misma sesión: conserva participantes, retos y
 * código, y borra el historial de turnos, asignaciones y votos del juego actual.
 */
export async function rematchGame(
  sessionId: string,
  operationId: string,
): Promise<{ snapshot: SessionSnapshot }> {
  const normalizedOperationId = requireOperationId(operationId);

  await prisma.$transaction(async (tx) => {
    try {
      await tx.gameOperation.create({
        data: {
          sessionId,
          operationId: normalizedOperationId,
          type: 'REMATCH_GAME',
          status: 'PROCESSING',
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new HttpError(
          409,
          'DUPLICATE_OPERATION',
          'La acción ya fue procesada.',
        );
      }
      throw error;
    }

    const session = await tx.session.findUnique({
      where: { id: sessionId },
      include: { participants: true, challenges: true },
    });

    if (!session) {
      throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
    }

    if (session.status !== 'FINISHED') {
      throw new HttpError(
        409,
        'INVALID_STATUS',
        'Solo puedes preparar un nuevo juego cuando el actual haya finalizado.',
      );
    }

    await tx.turn.deleteMany({ where: { sessionId } });
    await tx.gameEvent.deleteMany({ where: { sessionId } });

    const activeParticipants = session.participants.filter(
      (participant) => participant.isActive,
    ).length;
    const activeChallenges = session.challenges.filter(
      (challenge) => challenge.isActive,
    ).length;
    const nextStatus =
      activeParticipants >= 2 && activeChallenges >= 1 ? 'READY' : 'WAITING';

    await tx.session.update({
      where: { id: sessionId },
      data: {
        status: nextStatus,
        phase: null,
        version: { increment: 1 },
        currentRound: 1,
        currentTurnActivationId: null,
        selectedParticipantId: null,
        activeChallengeAssignmentId: null,
        roundEligibleIdsJson: null,
        startedAt: null,
        finishedAt: null,
      },
    });

    await tx.gameOperation.update({
      where: {
        sessionId_operationId: { sessionId, operationId: normalizedOperationId },
      },
      data: { status: 'COMPLETED' },
    });
  });

  const snapshot = await buildSnapshotById(sessionId);
  emitSnapshot(sessionId, snapshot);

  return { snapshot };
}

import { Prisma } from '@prisma/client';
import type {
  ChallengeAssignmentStatus,
  ConnectionStatus,
  SessionPhase,
  SessionSnapshot,
  SessionStatus,
  TurnActivationStatus,
} from '@ruleta/shared';
import { prisma } from '../lib/prisma';
import { HttpError } from '../http/errors';
import { eligibleParticipants, getTurnHolder } from '../game/rules';
import type { GameState } from '../game/types';

export const sessionInclude = Prisma.validator<Prisma.SessionInclude>()({
  participants: { orderBy: { joinedAt: 'asc' } },
  challenges: { orderBy: { createdAt: 'asc' } },
  turns: { include: { activations: true } },
  assignments: true,
});

type SessionWithRelations = Prisma.SessionGetPayload<{
  include: typeof sessionInclude;
}>;

export function toGameState(session: SessionWithRelations): GameState {
  return {
    session: {
      id: session.id,
      status: session.status as SessionStatus,
      phase: session.phase as SessionPhase | null,
      currentTurnActivationId: session.currentTurnActivationId,
      selectedParticipantId: session.selectedParticipantId,
      activeChallengeAssignmentId: session.activeChallengeAssignmentId,
      version: session.version,
      totalRounds: session.totalRounds,
      currentRound: session.currentRound,
    },
    participants: session.participants.map((participant) => ({
      id: participant.id,
      name: participant.name,
      isActive: participant.isActive,
    })),
    turns: session.turns.map((turn) => ({
      id: turn.id,
      participantId: turn.participantId,
      turnNumber: turn.turnNumber,
    })),
    activations: session.turns.flatMap((turn) =>
      turn.activations.map((activation) => ({
        id: activation.id,
        turnId: activation.turnId,
        activationNumber: activation.activationNumber,
        roundNumber: activation.roundNumber,
        status: activation.status as TurnActivationStatus,
      })),
    ),
    assignments: session.assignments.map((assignment) => ({
      id: assignment.id,
      turnActivationId: assignment.turnActivationId,
      participantId: assignment.participantId,
      challengeId: assignment.challengeId,
      status: assignment.status as ChallengeAssignmentStatus,
    })),
    challenges: session.challenges.map((challenge) => ({
      id: challenge.id,
      title: challenge.title,
      category: challenge.category,
      isActive: challenge.isActive,
    })),
  };
}

function toSnapshot(session: SessionWithRelations): SessionSnapshot {
  const state = toGameState(session);
  const activeAssignment = session.assignments.find(
    (assignment) => assignment.id === session.activeChallengeAssignmentId,
  );
  const activeChallenge = activeAssignment
    ? session.challenges.find(
        (challenge) => challenge.id === activeAssignment.challengeId,
      )
    : undefined;

  return {
    session: {
      id: session.id,
      code: session.code,
      name: session.name,
      status: session.status as SessionStatus,
      phase: session.phase as SessionPhase | null,
      version: session.version,
      totalRounds: session.totalRounds,
      currentRound: session.currentRound,
    },
    participants: session.participants.map((participant) => ({
      id: participant.id,
      name: participant.name,
      isActive: participant.isActive,
      connectionStatus: participant.connectionStatus as ConnectionStatus,
    })),
    eligibleParticipantIds: eligibleParticipants(state).map(
      (participant) => participant.id,
    ),
    turnHolderId: getTurnHolder(state)?.id ?? null,
    selectedParticipantId: session.selectedParticipantId,
    activeChallenge:
      activeAssignment && activeChallenge
        ? {
            assignmentId: activeAssignment.id,
            challengeId: activeChallenge.id,
            title: activeChallenge.title,
          }
        : null,
    challenges: session.challenges.map((challenge) => ({
      id: challenge.id,
      title: challenge.title,
      category: challenge.category,
      isActive: challenge.isActive,
    })),
    serverTime: new Date().toISOString(),
  };
}

export async function loadGameStateById(sessionId: string): Promise<GameState> {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: sessionInclude,
  });

  if (!session) {
    throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
  }

  return toGameState(session);
}

export async function buildSnapshotById(
  sessionId: string,
): Promise<SessionSnapshot> {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: sessionInclude,
  });

  if (!session) {
    throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
  }

  return toSnapshot(session);
}

export async function buildSnapshotByCode(code: string): Promise<SessionSnapshot> {
  const session = await prisma.session.findUnique({
    where: { code: code.trim().toUpperCase() },
    include: sessionInclude,
  });

  if (!session) {
    throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
  }

  return toSnapshot(session);
}

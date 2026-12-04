import { Prisma } from '@prisma/client';
import type {
  ChallengeAssignmentStatus,
  ConnectionStatus,
  RankingEntry,
  RankingsView,
  SessionPhase,
  SessionSnapshot,
  SessionStatus,
  TurnActivationStatus,
  UnscoredParticipant,
  VotingView,
} from '@ruleta/shared';
import { prisma } from '../lib/prisma';
import { HttpError } from '../http/errors';
import { eligibleParticipants, getTurnHolder } from '../game/rules';
import type { GameState } from '../game/types';

export const sessionInclude = Prisma.validator<Prisma.SessionInclude>()({
  participants: { orderBy: { joinedAt: 'asc' } },
  challenges: { orderBy: { createdAt: 'asc' } },
  turns: { include: { activations: true } },
  assignments: { include: { votes: true } },
});

type SessionWithRelations = Prisma.SessionGetPayload<{
  include: typeof sessionInclude;
}>;

function parseIdList(value: string | null): string[] | null {
  if (!value) {
    return null;
  }
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return null;
    }
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return null;
  }
}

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
      roundEligibleIds: parseIdList(session.roundEligibleIdsJson),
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
      score: assignment.score,
      votesCount: assignment.votesCount,
      voterIds: parseIdList(assignment.voterIdsJson),
      cancelReason: assignment.cancelReason,
    })),
    challenges: session.challenges.map((challenge) => ({
      id: challenge.id,
      title: challenge.title,
      category: challenge.category,
      isActive: challenge.isActive,
    })),
    votes: session.assignments.flatMap((assignment) =>
      assignment.votes.map((vote) => ({
        assignmentId: vote.assignmentId,
        voterParticipantId: vote.voterParticipantId,
        score: vote.score,
      })),
    ),
  };
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

interface ScoreAccumulator {
  participantId: string;
  name: string;
  participations: number;
  totalPoints: number;
}

function buildRanking(
  scored: Map<string, ScoreAccumulator>,
): RankingEntry[] {
  const entries = [...scored.values()].map((entry) => ({
    participantId: entry.participantId,
    name: entry.name,
    position: 0,
    participations: entry.participations,
    totalPoints: roundToTwoDecimals(entry.totalPoints),
    average: roundToTwoDecimals(entry.totalPoints / entry.participations),
  }));

  entries.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) {
      return b.totalPoints - a.totalPoints;
    }
    if (b.average !== a.average) {
      return b.average - a.average;
    }
    return a.name.localeCompare(b.name);
  });

  let previousKey = '';
  return entries.map((entry, index) => {
    const key = `${entry.totalPoints}|${entry.average}`;
    if (index === 0 || key !== previousKey) {
      entry.position = index + 1;
    } else {
      entry.position = entries[index - 1].position;
    }
    previousKey = key;
    return entry;
  });
}

function accumulate(
  accumulator: Map<string, ScoreAccumulator>,
  participantId: string,
  name: string,
  score: number,
): void {
  const current = accumulator.get(participantId);
  if (current) {
    current.participations += 1;
    current.totalPoints += score;
    return;
  }
  accumulator.set(participantId, {
    participantId,
    name,
    participations: 1,
    totalPoints: score,
  });
}

function buildRankings(session: SessionWithRelations): RankingsView {
  const participantNames = new Map(
    session.participants.map((participant) => [participant.id, participant.name]),
  );

  const activationRound = new Map<string, number>();
  for (const turn of session.turns) {
    for (const activation of turn.activations) {
      activationRound.set(activation.id, activation.roundNumber);
    }
  }

  const overall = new Map<string, ScoreAccumulator>();
  const round = new Map<string, ScoreAccumulator>();

  for (const assignment of session.assignments) {
    if (assignment.status !== 'COMPLETED' || assignment.score === null) {
      continue;
    }
    const name = participantNames.get(assignment.participantId) ?? '';
    accumulate(overall, assignment.participantId, name, assignment.score);
    if (activationRound.get(assignment.turnActivationId) === session.currentRound) {
      accumulate(round, assignment.participantId, name, assignment.score);
    }
  }

  const overallRanking = buildRanking(overall);
  const roundRanking = buildRanking(round);

  const scoredIds = new Set(overallRanking.map((entry) => entry.participantId));

  const skippedByParticipant = new Map<string, number>();
  const annulledByParticipant = new Map<string, number>();

  for (const assignment of session.assignments) {
    if (assignment.status === 'SKIPPED') {
      skippedByParticipant.set(
        assignment.participantId,
        (skippedByParticipant.get(assignment.participantId) ?? 0) + 1,
      );
    }
    if (assignment.status === 'ANNULLED') {
      annulledByParticipant.set(
        assignment.participantId,
        (annulledByParticipant.get(assignment.participantId) ?? 0) + 1,
      );
    }
  }

  for (const turn of session.turns) {
    for (const activation of turn.activations) {
      if (activation.status === 'SKIPPED') {
        skippedByParticipant.set(
          turn.participantId,
          (skippedByParticipant.get(turn.participantId) ?? 0) + 1,
        );
      }
    }
  }

  const unscored: UnscoredParticipant[] = session.participants
    .filter((participant) => !scoredIds.has(participant.id))
    .map((participant) => ({
      participantId: participant.id,
      name: participant.name,
      skipped: skippedByParticipant.get(participant.id) ?? 0,
      annulled: annulledByParticipant.get(participant.id) ?? 0,
    }));

  return { round: roundRanking, overall: overallRanking, unscored };
}

function buildVoting(session: SessionWithRelations): VotingView | null {
  if (session.phase !== 'VOTING') {
    return null;
  }

  const assignment = session.assignments.find(
    (item) => item.id === session.activeChallengeAssignmentId,
  );
  if (!assignment || assignment.status !== 'ASSIGNED') {
    return null;
  }

  const voterIds = parseIdList(assignment.voterIdsJson);
  if (voterIds === null) {
    return null;
  }

  const participantById = new Map(
    session.participants.map((participant) => [participant.id, participant]),
  );
  const evaluated = participantById.get(assignment.participantId);
  const challenge = session.challenges.find(
    (item) => item.id === assignment.challengeId,
  );

  const votedIds = new Set(
    assignment.votes.map((vote) => vote.voterParticipantId),
  );

  const voters = voterIds.map((voterId) => {
    const participant = participantById.get(voterId);
    return {
      participantId: voterId,
      name: participant?.name ?? '',
      hasVoted: votedIds.has(voterId),
      isActive: participant?.isActive ?? false,
      connectionStatus: (participant?.connectionStatus ??
        'disconnected') as ConnectionStatus,
    };
  });

  return {
    assignmentId: assignment.id,
    participantId: assignment.participantId,
    participantName: evaluated?.name ?? '',
    challengeTitle: challenge?.title ?? '',
    voters,
    votesReceived: voters.filter((voter) => voter.hasVoted).length,
    votesRequired: voters.length,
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

  const roundEligibleIds =
    parseIdList(session.roundEligibleIdsJson) ??
    session.participants
      .filter((participant) => participant.isActive)
      .map((participant) => participant.id);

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
    round: {
      number: session.currentRound,
      total: session.totalRounds,
      eligibleParticipantIds: roundEligibleIds,
    },
    voting: buildVoting(session),
    rankings: buildRankings(session),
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

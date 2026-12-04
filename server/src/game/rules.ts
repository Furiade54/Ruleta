import type { Challenge, GameState, Participant, Turn } from './types';

const RESOLVED_STATUSES = new Set(['COMPLETED', 'SKIPPED']);

export function hasResolvedAssignmentInCurrentRound(
  state: GameState,
  participantId: string,
): boolean {
  const resolvedActivationIds = new Set(
    state.assignments
      .filter(
        (assignment) =>
          assignment.participantId === participantId &&
          RESOLVED_STATUSES.has(assignment.status),
      )
      .map((assignment) => assignment.turnActivationId),
  );

  if (resolvedActivationIds.size === 0) {
    return false;
  }

  return state.activations.some(
    (activation) =>
      activation.roundNumber === state.session.currentRound &&
      resolvedActivationIds.has(activation.id),
  );
}

export function isEligible(state: GameState, participant: Participant): boolean {
  return (
    participant.isActive &&
    !hasResolvedAssignmentInCurrentRound(state, participant.id)
  );
}

export function eligibleParticipants(state: GameState): Participant[] {
  return state.participants.filter((participant) => isEligible(state, participant));
}

export function getCurrentActivation(state: GameState) {
  const activationId = state.session.currentTurnActivationId;
  if (!activationId) {
    return undefined;
  }
  return state.activations.find((activation) => activation.id === activationId);
}

export function getTurn(state: GameState, turnId: string): Turn | undefined {
  return state.turns.find((turn) => turn.id === turnId);
}

export function getTurnHolder(state: GameState): Participant | undefined {
  const activation = getCurrentActivation(state);
  if (!activation) {
    return undefined;
  }

  const turn = getTurn(state, activation.turnId);
  if (!turn) {
    return undefined;
  }

  return state.participants.find((participant) => participant.id === turn.participantId);
}

export function selectableParticipants(state: GameState): Participant[] {
  const holder = getTurnHolder(state);
  return eligibleParticipants(state).filter(
    (participant) => participant.id !== holder?.id,
  );
}

export function activeChallenges(state: GameState): Challenge[] {
  return state.challenges.filter((challenge) => challenge.isActive);
}

export function usedChallengeIds(state: GameState): Set<string> {
  return new Set(
    state.assignments
      .filter((assignment) => assignment.status !== 'CANCELLED')
      .map((assignment) => assignment.challengeId),
  );
}

export function selectableChallenges(state: GameState): Challenge[] {
  const active = activeChallenges(state);
  const used = usedChallengeIds(state);
  const unused = active.filter((challenge) => !used.has(challenge.id));
  return unused.length > 0 ? unused : active;
}

export function validateStart(state: GameState): string[] {
  const reasons: string[] = [];

  if (state.session.status !== 'READY') {
    reasons.push('La sesión debe estar en estado READY para iniciar.');
  }

  const activeParticipants = state.participants.filter(
    (participant) => participant.isActive,
  );
  if (activeParticipants.length < 2) {
    reasons.push('Se necesitan al menos dos participantes activos.');
  }

  if (activeChallenges(state).length === 0) {
    reasons.push('Se necesita al menos un reto activo.');
  }

  return reasons;
}

export function nextActiveTurn(
  state: GameState,
  currentTurnId: string,
): Turn | undefined {
  const turns = [...state.turns].sort((a, b) => a.turnNumber - b.turnNumber);
  if (turns.length === 0) {
    return undefined;
  }

  const currentIndex = turns.findIndex((turn) => turn.id === currentTurnId);
  const start = currentIndex >= 0 ? currentIndex : -1;

  for (let offset = 1; offset <= turns.length; offset += 1) {
    const candidate = turns[(start + offset + turns.length) % turns.length];
    const participant = state.participants.find(
      (item) => item.id === candidate.participantId,
    );
    if (participant?.isActive) {
      return candidate;
    }
  }

  return undefined;
}

export function nextActivationNumber(state: GameState, turnId: string): number {
  const numbers = state.activations
    .filter((activation) => activation.turnId === turnId)
    .map((activation) => activation.activationNumber);

  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
}

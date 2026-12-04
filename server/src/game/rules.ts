import type { Challenge, GameState, Participant, Turn } from './types';

const TERMINAL_ASSIGNMENT_STATUSES = new Set(['COMPLETED', 'SKIPPED', 'ANNULLED']);
const TERMINAL_ACTIVATION_STATUSES = new Set(['COMPLETED', 'SKIPPED', 'CANCELLED']);

function activationRound(state: GameState, activationId: string): number | undefined {
  return state.activations.find((activation) => activation.id === activationId)
    ?.roundNumber;
}

export function hasResolvedAssignmentInCurrentRound(
  state: GameState,
  participantId: string,
): boolean {
  const round = state.session.currentRound;

  return state.assignments.some(
    (assignment) =>
      assignment.participantId === participantId &&
      TERMINAL_ASSIGNMENT_STATUSES.has(assignment.status) &&
      activationRound(state, assignment.turnActivationId) === round,
  );
}

/**
 * Una participación queda consumida cuando el participante realizó un reto
 * terminal (COMPLETED, SKIPPED o ANNULLED) en la ronda o cuando su propio turno
 * fue omitido por inactividad (SKIPPED) o cancelado (CANCELLED).
 */
export function hasConsumedParticipation(
  state: GameState,
  participantId: string,
): boolean {
  if (hasResolvedAssignmentInCurrentRound(state, participantId)) {
    return true;
  }

  const round = state.session.currentRound;
  const turnIds = state.turns
    .filter((turn) => turn.participantId === participantId)
    .map((turn) => turn.id);

  return state.activations.some(
    (activation) =>
      turnIds.includes(activation.turnId) &&
      activation.roundNumber === round &&
      (activation.status === 'SKIPPED' || activation.status === 'CANCELLED'),
  );
}

function isInRoundRoster(state: GameState, participantId: string): boolean {
  if (state.session.roundEligibleIds === null) {
    return true;
  }
  return state.session.roundEligibleIds.includes(participantId);
}

export function isEligible(state: GameState, participant: Participant): boolean {
  return (
    participant.isActive &&
    isInRoundRoster(state, participant.id) &&
    !hasConsumedParticipation(state, participant.id)
  );
}

export function eligibleParticipants(state: GameState): Participant[] {
  return state.participants.filter((participant) => isEligible(state, participant));
}

/** Roster congelado de la ronda actual (o todos los turnos si no está congelado). */
export function currentRoundRosterIds(state: GameState): string[] {
  if (state.session.roundEligibleIds !== null) {
    return state.session.roundEligibleIds;
  }
  return state.turns.map((turn) => turn.participantId);
}

/** Elegibles al iniciar una ronda: activos que además tienen un turno fijado. */
export function eligibleRosterForNewRound(state: GameState): string[] {
  const turnParticipantIds = new Set(
    state.turns.map((turn) => turn.participantId),
  );

  return state.participants
    .filter(
      (participant) =>
        participant.isActive && turnParticipantIds.has(participant.id),
    )
    .map((participant) => participant.id);
}

/**
 * Única condición de cierre de ronda: todos los elegibles del roster ya
 * consumieron su turno (COMPLETED, SKIPPED o CANCELLED) en la ronda actual.
 */
export function isRoundComplete(state: GameState): boolean {
  const roster = currentRoundRosterIds(state);
  if (roster.length === 0) {
    return true;
  }

  const round = state.session.currentRound;

  return roster.every((participantId) => {
    const turn = state.turns.find(
      (candidate) => candidate.participantId === participantId,
    );
    if (!turn) {
      return true;
    }

    return state.activations.some(
      (activation) =>
        activation.turnId === turn.id &&
        activation.roundNumber === round &&
        TERMINAL_ACTIVATION_STATUSES.has(activation.status),
    );
  });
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

/**
 * Siguiente turno del ciclo, sin importar si su titular sigue activo. El motor
 * decide después si se activa o si el turno se registra como SKIPPED.
 */
export function nextTurnInCycle(
  state: GameState,
  currentTurnId: string,
): Turn | undefined {
  const turns = [...state.turns].sort((a, b) => a.turnNumber - b.turnNumber);
  if (turns.length === 0) {
    return undefined;
  }

  const currentIndex = turns.findIndex((turn) => turn.id === currentTurnId);
  const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % turns.length : 0;

  return turns[nextIndex];
}

export function nextActivationNumber(state: GameState, turnId: string): number {
  const numbers = state.activations
    .filter((activation) => activation.turnId === turnId)
    .map((activation) => activation.activationNumber);

  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
}

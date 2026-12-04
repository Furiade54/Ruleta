import type { SessionPhase } from '@ruleta/shared';
import { GameError } from './errors';
import type { RandomSource } from './rng';
import {
  activeChallenges,
  eligibleParticipants,
  getCurrentActivation,
  getTurn,
  getTurnHolder,
  nextActivationNumber,
  nextActiveTurn,
  selectableChallenges,
  selectableParticipants,
  validateStart,
} from './rules';
import type {
  ChallengeAssignment,
  GameState,
  TurnActivation,
} from './types';

export interface EngineContext {
  newId: () => string;
  rng: RandomSource;
}

export type GameAction =
  | { type: 'START_GAME' }
  | { type: 'SPIN_PARTICIPANTS'; actorId: string }
  | { type: 'SPIN_CHALLENGE'; actorId: string }
  | {
      type: 'RESOLVE_CHALLENGE';
      assignmentId: string;
      resolution: 'COMPLETED' | 'SKIPPED' | 'REASSIGN';
      challengeId?: string;
    }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'FINISH' }
  | { type: 'DEACTIVATE_PARTICIPANT'; participantId: string }
  | { type: 'REACTIVATE_PARTICIPANT'; participantId: string };

export interface EngineEvent {
  type: string;
  payload: Record<string, unknown>;
}

export interface EngineResult {
  state: GameState;
  events: EngineEvent[];
}

function clone(state: GameState): GameState {
  return structuredClone(state);
}

function bumpVersion(state: GameState): void {
  state.session.version += 1;
}

function ensurePlaying(state: GameState): void {
  if (state.session.status !== 'PLAYING') {
    throw new GameError('GAME_NOT_PLAYING', 'El juego no está en curso.');
  }
}

function assertPhase(state: GameState, phase: SessionPhase): void {
  if (state.session.phase !== phase) {
    throw new GameError(
      'INVALID_PHASE',
      `La fase actual no permite esta acción (${state.session.phase ?? 'sin fase'}).`,
    );
  }
}

function cancelActiveAssignment(state: GameState, events: EngineEvent[]): void {
  const assignmentId = state.session.activeChallengeAssignmentId;
  if (!assignmentId) {
    return;
  }

  const assignment = state.assignments.find((item) => item.id === assignmentId);
  if (assignment?.status === 'ASSIGNED') {
    assignment.status = 'CANCELLED';
    events.push({
      type: 'challenge:skipped',
      payload: {
        assignmentId: assignment.id,
        participantId: assignment.participantId,
        reason: 'cancelled',
      },
    });
  }

  state.session.activeChallengeAssignmentId = null;
}

function finishGame(state: GameState, events: EngineEvent[]): void {
  cancelActiveAssignment(state, events);

  const activation = getCurrentActivation(state);
  if (activation?.status === 'ACTIVE') {
    activation.status = 'CANCELLED';
  }

  state.session.status = 'FINISHED';
  state.session.phase = null;
  state.session.currentTurnActivationId = null;
  state.session.selectedParticipantId = null;

  events.push({ type: 'game:finished', payload: {} });
}

function enterRound(state: GameState, events: EngineEvent[]): void {
  const eligible = eligibleParticipants(state);

  if (eligible.length === 0) {
    finishGame(state, events);
    return;
  }

  if (eligible.length === 1) {
    const lastParticipant = eligible[0];
    state.session.selectedParticipantId = lastParticipant.id;
    state.session.phase = 'SPIN_CHALLENGE';
    events.push({
      type: 'challenge:activated',
      payload: { participantId: lastParticipant.id, direct: true },
    });
    return;
  }

  state.session.selectedParticipantId = null;
  state.session.phase = 'SPIN_PARTICIPANTS';
  events.push({
    type: 'turn:activated',
    payload: { turnHolderId: getTurnHolder(state)?.id ?? null },
  });
}

function advanceTurn(
  state: GameState,
  completedTurnId: string,
  context: EngineContext,
  events: EngineEvent[],
): void {
  const nextTurn = nextActiveTurn(state, completedTurnId);
  if (!nextTurn) {
    finishGame(state, events);
    return;
  }

  const completedTurn = getTurn(state, completedTurnId);
  const startsNewRound =
    !completedTurn || nextTurn.turnNumber <= completedTurn.turnNumber;

  if (
    startsNewRound &&
    state.session.currentRound >= state.session.totalRounds
  ) {
    finishGame(state, events);
    return;
  }

  if (startsNewRound) {
    state.session.currentRound += 1;
    events.push({
      type: 'round:started',
      payload: {
        roundNumber: state.session.currentRound,
        totalRounds: state.session.totalRounds,
      },
    });
  }

  const activation: TurnActivation = {
    id: context.newId(),
    turnId: nextTurn.id,
    activationNumber: nextActivationNumber(state, nextTurn.id),
    roundNumber: state.session.currentRound,
    status: 'ACTIVE',
  };

  state.activations.push(activation);
  state.session.currentTurnActivationId = activation.id;
  enterRound(state, events);
}

function startGame(
  state: GameState,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  const reasons = validateStart(state);
  if (reasons.length > 0) {
    throw new GameError('SESSION_NOT_READY', reasons.join(' '));
  }

  const activeParticipants = state.participants.filter(
    (participant) => participant.isActive,
  );

  state.turns = activeParticipants.map((participant, index) => ({
    id: context.newId(),
    participantId: participant.id,
    turnNumber: index + 1,
  }));

  const firstTurn = state.turns[0];
  const activation: TurnActivation = {
    id: context.newId(),
    turnId: firstTurn.id,
    activationNumber: 1,
    roundNumber: 1,
    status: 'ACTIVE',
  };

  state.activations = [activation];
  state.session.currentTurnActivationId = activation.id;
  state.session.selectedParticipantId = null;
  state.session.activeChallengeAssignmentId = null;
  state.session.status = 'PLAYING';
  state.session.currentRound = 1;

  bumpVersion(state);
  events.push({ type: 'game:started', payload: { sessionId: state.session.id } });
  enterRound(state, events);

  return { state, events };
}

function spinParticipants(
  state: GameState,
  actorId: string,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'SPIN_PARTICIPANTS');

  const holder = getTurnHolder(state);
  if (!holder) {
    throw new GameError('NO_TURN_HOLDER', 'No hay un titular de turno activo.');
  }
  if (holder.id !== actorId) {
    throw new GameError('NOT_TURN_HOLDER', 'Solo el titular del turno puede girar.');
  }

  const candidates = selectableParticipants(state);
  if (candidates.length === 0) {
    throw new GameError(
      'NO_SELECTABLE_PARTICIPANTS',
      'No hay participantes seleccionables en esta ronda.',
    );
  }

  const selected = candidates[context.rng.nextInt(candidates.length)];
  state.session.selectedParticipantId = selected.id;
  state.session.phase = 'SPIN_CHALLENGE';

  bumpVersion(state);
  events.push({
    type: 'wheel:result',
    payload: { selectedParticipantId: selected.id },
  });

  return { state, events };
}

function spinChallenge(
  state: GameState,
  actorId: string,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'SPIN_CHALLENGE');

  const selectedId = state.session.selectedParticipantId;
  if (!selectedId) {
    throw new GameError('NO_SELECTED_PARTICIPANT', 'No hay participante seleccionado.');
  }
  if (selectedId !== actorId) {
    throw new GameError(
      'NOT_SELECTED_PARTICIPANT',
      'Solo el participante seleccionado puede girar la ruleta de retos.',
    );
  }

  const activation = getCurrentActivation(state);
  if (!activation) {
    throw new GameError('NO_ACTIVE_TURN', 'No hay una activación de turno vigente.');
  }

  const options = selectableChallenges(state);
  if (options.length === 0) {
    throw new GameError('NO_ACTIVE_CHALLENGES', 'No hay retos activos disponibles.');
  }

  const challenge = options[context.rng.nextInt(options.length)];
  const assignment: ChallengeAssignment = {
    id: context.newId(),
    turnActivationId: activation.id,
    participantId: selectedId,
    challengeId: challenge.id,
    status: 'ASSIGNED',
  };

  state.assignments.push(assignment);
  state.session.activeChallengeAssignmentId = assignment.id;
  state.session.phase = 'CHALLENGE_ACTIVE';

  bumpVersion(state);
  events.push({
    type: 'challenge:assigned',
    payload: {
      assignmentId: assignment.id,
      participantId: selectedId,
      challengeId: challenge.id,
      title: challenge.title,
    },
  });

  return { state, events };
}

function reassignChallenge(
  state: GameState,
  assignment: ChallengeAssignment,
  requestedChallengeId: string | undefined,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  const options = activeChallenges(state).filter(
    (challenge) => challenge.id !== assignment.challengeId,
  );

  if (options.length === 0) {
    throw new GameError(
      'NO_ALTERNATIVE_CHALLENGE',
      'No hay otro reto activo para reasignar.',
    );
  }

  const challenge = requestedChallengeId
    ? options.find((item) => item.id === requestedChallengeId)
    : options[context.rng.nextInt(options.length)];

  if (!challenge) {
    throw new GameError(
      'INVALID_CHALLENGE',
      'El reto solicitado no está activo o no es una alternativa válida.',
    );
  }

  assignment.status = 'CANCELLED';

  const newAssignment: ChallengeAssignment = {
    id: context.newId(),
    turnActivationId: assignment.turnActivationId,
    participantId: assignment.participantId,
    challengeId: challenge.id,
    status: 'ASSIGNED',
  };

  state.assignments.push(newAssignment);
  state.session.activeChallengeAssignmentId = newAssignment.id;

  bumpVersion(state);
  events.push({
    type: 'challenge:reassigned',
    payload: {
      assignmentId: newAssignment.id,
      participantId: newAssignment.participantId,
      challengeId: challenge.id,
      title: challenge.title,
    },
  });

  return { state, events };
}

function resolveChallenge(
  state: GameState,
  action: Extract<GameAction, { type: 'RESOLVE_CHALLENGE' }>,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'CHALLENGE_ACTIVE');

  const assignment = state.assignments.find(
    (item) => item.id === action.assignmentId,
  );
  if (!assignment || assignment.status !== 'ASSIGNED') {
    throw new GameError('INVALID_ASSIGNMENT', 'La asignación no está vigente.');
  }

  if (state.session.activeChallengeAssignmentId !== assignment.id) {
    throw new GameError(
      'INVALID_ASSIGNMENT',
      'La asignación no coincide con el reto vigente de la sesión.',
    );
  }

  if (action.resolution === 'REASSIGN') {
    return reassignChallenge(
      state,
      assignment,
      action.challengeId,
      context,
      events,
    );
  }

  assignment.status = action.resolution;
  state.session.activeChallengeAssignmentId = null;
  state.session.selectedParticipantId = null;

  const activation = getCurrentActivation(state);
  const completedTurnId = activation?.turnId;
  if (activation) {
    activation.status = 'COMPLETED';
  }
  state.session.currentTurnActivationId = null;

  bumpVersion(state);
  events.push({
    type:
      action.resolution === 'COMPLETED'
        ? 'challenge:completed'
        : 'challenge:skipped',
    payload: {
      assignmentId: assignment.id,
      participantId: assignment.participantId,
      challengeId: assignment.challengeId,
    },
  });

  if (completedTurnId) {
    advanceTurn(state, completedTurnId, context, events);
  } else {
    finishGame(state, events);
  }

  return { state, events };
}

function pauseGame(state: GameState, events: EngineEvent[]): EngineResult {
  if (state.session.status !== 'READY' && state.session.status !== 'PLAYING') {
    throw new GameError(
      'INVALID_STATUS',
      'Solo se puede pausar una sesión lista o en juego.',
    );
  }

  state.session.status = 'PAUSED';
  bumpVersion(state);
  events.push({ type: 'game:paused', payload: {} });
  return { state, events };
}

function resumeGame(state: GameState, events: EngineEvent[]): EngineResult {
  if (state.session.status !== 'PAUSED') {
    throw new GameError('INVALID_STATUS', 'La sesión no está pausada.');
  }

  state.session.status = state.session.phase ? 'PLAYING' : 'READY';
  bumpVersion(state);
  events.push({ type: 'game:resumed', payload: {} });
  return { state, events };
}

function finishByOrganizer(state: GameState, events: EngineEvent[]): EngineResult {
  if (state.session.status === 'FINISHED') {
    throw new GameError('INVALID_STATUS', 'La sesión ya está finalizada.');
  }

  finishGame(state, events);
  bumpVersion(state);
  return { state, events };
}

function deactivateParticipant(
  state: GameState,
  participantId: string,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  if (state.session.status === 'PAUSED' || state.session.status === 'FINISHED') {
    throw new GameError(
      'INVALID_STATUS',
      'No se puede desactivar a un participante en este estado.',
    );
  }

  const participant = state.participants.find((item) => item.id === participantId);
  if (!participant) {
    throw new GameError('PARTICIPANT_NOT_FOUND', 'El participante no existe.');
  }

  if (!participant.isActive) {
    return { state, events };
  }

  participant.isActive = false;

  if (state.session.status === 'PLAYING') {
    const activation = getCurrentActivation(state);
    const holder = getTurnHolder(state);
    const hasActiveChallenge =
      state.session.phase === 'CHALLENGE_ACTIVE' &&
      Boolean(state.session.activeChallengeAssignmentId);

    if (holder?.id === participant.id && !hasActiveChallenge) {
      const turnId = activation?.turnId;
      if (activation?.status === 'ACTIVE') {
        activation.status = 'CANCELLED';
      }
      cancelActiveAssignment(state, events);
      state.session.currentTurnActivationId = null;
      state.session.selectedParticipantId = null;

      if (turnId) {
        advanceTurn(state, turnId, context, events);
      } else {
        finishGame(state, events);
      }
    } else if (state.session.selectedParticipantId === participant.id) {
      cancelActiveAssignment(state, events);
      state.session.selectedParticipantId = null;
      state.session.phase = 'SPIN_PARTICIPANTS';
      enterRound(state, events);
    }
  }

  bumpVersion(state);
  events.push({
    type: 'participant:updated',
    payload: { participantId: participant.id, isActive: false },
  });

  return { state, events };
}

function reactivateParticipant(
  state: GameState,
  participantId: string,
  events: EngineEvent[],
): EngineResult {
  if (state.session.status === 'PAUSED' || state.session.status === 'FINISHED') {
    throw new GameError(
      'INVALID_STATUS',
      'No se puede reactivar a un participante en este estado.',
    );
  }

  const participant = state.participants.find((item) => item.id === participantId);
  if (!participant) {
    throw new GameError('PARTICIPANT_NOT_FOUND', 'El participante no existe.');
  }

  if (participant.isActive) {
    return { state, events };
  }

  participant.isActive = true;
  bumpVersion(state);
  events.push({
    type: 'participant:updated',
    payload: { participantId: participant.id, isActive: true },
  });

  return { state, events };
}

export function reduce(
  currentState: GameState,
  action: GameAction,
  context: EngineContext,
): EngineResult {
  const state = clone(currentState);
  const events: EngineEvent[] = [];

  switch (action.type) {
    case 'START_GAME':
      return startGame(state, context, events);
    case 'SPIN_PARTICIPANTS':
      return spinParticipants(state, action.actorId, context, events);
    case 'SPIN_CHALLENGE':
      return spinChallenge(state, action.actorId, context, events);
    case 'RESOLVE_CHALLENGE':
      return resolveChallenge(state, action, context, events);
    case 'PAUSE':
      return pauseGame(state, events);
    case 'RESUME':
      return resumeGame(state, events);
    case 'FINISH':
      return finishByOrganizer(state, events);
    case 'DEACTIVATE_PARTICIPANT':
      return deactivateParticipant(
        state,
        action.participantId,
        context,
        events,
      );
    case 'REACTIVATE_PARTICIPANT':
      return reactivateParticipant(state, action.participantId, events);
    default:
      throw new GameError('UNKNOWN_ACTION', 'Acción de juego desconocida.');
  }
}

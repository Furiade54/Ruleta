import type { SessionPhase } from '@ruleta/shared';
import { GameError } from './errors';
import type { RandomSource } from './rng';
import {
  activeChallenges,
  eligibleParticipants,
  eligibleRosterForNewRound,
  getCurrentActivation,
  getTurn,
  getTurnHolder,
  isRoundComplete,
  nextActivationNumber,
  nextTurnInCycle,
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
  | { type: 'VOTE_SUBMIT'; voterId: string; score: number }
  | { type: 'CLOSE_VOTING' }
  | { type: 'CANCEL_PARTICIPATION'; reason: string }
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

function findActiveAssignment(state: GameState): ChallengeAssignment | undefined {
  const assignmentId = state.session.activeChallengeAssignmentId;
  if (!assignmentId) {
    return undefined;
  }
  return state.assignments.find((item) => item.id === assignmentId);
}

function cancelActiveAssignment(state: GameState, events: EngineEvent[]): void {
  const assignment = findActiveAssignment(state);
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

/**
 * Único punto que decide el cierre de ronda. Devuelve true si la ronda avanzó o
 * la sesión terminó, false si la ronda sigue abierta.
 */
function evaluateRoundCompletion(
  state: GameState,
  events: EngineEvent[],
): boolean {
  if (!isRoundComplete(state)) {
    return false;
  }

  if (state.session.currentRound >= state.session.totalRounds) {
    finishGame(state, events);
    return true;
  }

  state.session.currentRound += 1;
  state.session.roundEligibleIds = eligibleRosterForNewRound(state);

  if (state.session.roundEligibleIds.length === 0) {
    finishGame(state, events);
    return true;
  }

  events.push({
    type: 'round:started',
    payload: {
      roundNumber: state.session.currentRound,
      totalRounds: state.session.totalRounds,
    },
  });

  return true;
}

function enterRound(state: GameState, events: EngineEvent[]): boolean {
  const pending = eligibleParticipants(state);

  if (pending.length === 0) {
    const activation = getCurrentActivation(state);
    if (activation?.status === 'ACTIVE') {
      activation.status = 'COMPLETED';
    }
    state.session.currentTurnActivationId = null;
    state.session.selectedParticipantId = null;
    return false;
  }

  if (pending.length === 1) {
    const lastParticipant = pending[0];
    state.session.selectedParticipantId = lastParticipant.id;
    state.session.phase = 'SPIN_CHALLENGE';
    events.push({
      type: 'challenge:activated',
      payload: { participantId: lastParticipant.id, direct: true },
    });
    return true;
  }

  state.session.selectedParticipantId = null;
  state.session.phase = 'SPIN_PARTICIPANTS';
  events.push({
    type: 'turn:activated',
    payload: { turnHolderId: getTurnHolder(state)?.id ?? null },
  });
  return true;
}

function advanceTurn(
  state: GameState,
  completedTurnId: string,
  context: EngineContext,
  events: EngineEvent[],
): void {
  let fromTurnId = completedTurnId;
  const maxIterations =
    state.turns.length * (state.session.totalRounds + 2) + 20;

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    evaluateRoundCompletion(state, events);
    if (state.session.status === 'FINISHED') {
      return;
    }

    const turn = nextTurnInCycle(state, fromTurnId);
    if (!turn) {
      finishGame(state, events);
      return;
    }
    fromTurnId = turn.id;

    const alreadyActivated = state.activations.some(
      (activation) =>
        activation.turnId === turn.id &&
        activation.roundNumber === state.session.currentRound,
    );
    if (alreadyActivated) {
      continue;
    }

    if (
      state.session.roundEligibleIds !== null &&
      !state.session.roundEligibleIds.includes(turn.participantId)
    ) {
      continue;
    }

    const holder = state.participants.find(
      (participant) => participant.id === turn.participantId,
    );
    if (!holder) {
      continue;
    }

    if (!holder.isActive) {
      const skipped: TurnActivation = {
        id: context.newId(),
        turnId: turn.id,
        activationNumber: nextActivationNumber(state, turn.id),
        roundNumber: state.session.currentRound,
        status: 'SKIPPED',
      };
      state.activations.push(skipped);
      events.push({
        type: 'turn:skipped',
        payload: {
          participantId: holder.id,
          roundNumber: state.session.currentRound,
        },
      });
      continue;
    }

    const activation: TurnActivation = {
      id: context.newId(),
      turnId: turn.id,
      activationNumber: nextActivationNumber(state, turn.id),
      roundNumber: state.session.currentRound,
      status: 'ACTIVE',
    };

    state.activations.push(activation);
    state.session.currentTurnActivationId = activation.id;
    bumpVersion(state);
    if (enterRound(state, events)) {
      return;
    }
  }

  finishGame(state, events);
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
  state.session.roundEligibleIds = eligibleRosterForNewRound(state);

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
    score: null,
    votesCount: null,
    voterIds: null,
    cancelReason: null,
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
    score: null,
    votesCount: null,
    voterIds: null,
    cancelReason: null,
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

function closeCurrentTurn(
  state: GameState,
  events: EngineEvent[],
  context: EngineContext,
): void {
  const activation = getCurrentActivation(state);
  const turnId = activation?.turnId;

  state.session.activeChallengeAssignmentId = null;
  state.session.selectedParticipantId = null;
  if (activation) {
    activation.status = 'COMPLETED';
  }
  state.session.currentTurnActivationId = null;

  bumpVersion(state);

  if (turnId) {
    advanceTurn(state, turnId, context, events);
  } else {
    finishGame(state, events);
  }
}

function resolveChallenge(
  state: GameState,
  action: Extract<GameAction, { type: 'RESOLVE_CHALLENGE' }>,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'CHALLENGE_ACTIVE');

  const assignment = findActiveAssignment(state);
  if (!assignment || assignment.status !== 'ASSIGNED') {
    throw new GameError('INVALID_ASSIGNMENT', 'La asignación no está vigente.');
  }

  if (assignment.id !== action.assignmentId) {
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

  if (action.resolution === 'SKIPPED') {
    assignment.status = 'SKIPPED';
    assignment.score = null;
    assignment.votesCount = 0;

    bumpVersion(state);
    events.push({
      type: 'challenge:skipped',
      payload: {
        assignmentId: assignment.id,
        participantId: assignment.participantId,
        challengeId: assignment.challengeId,
      },
    });

    closeCurrentTurn(state, events, context);
    return { state, events };
  }

  const voterIds = state.participants
    .filter(
      (participant) =>
        participant.isActive && participant.id !== assignment.participantId,
    )
    .map((participant) => participant.id);

  assignment.voterIds = voterIds;

  if (voterIds.length === 0) {
    assignment.status = 'COMPLETED';
    assignment.score = 0;
    assignment.votesCount = 0;

    bumpVersion(state);
    events.push({
      type: 'challenge:completed',
      payload: {
        assignmentId: assignment.id,
        participantId: assignment.participantId,
        challengeId: assignment.challengeId,
        score: 0,
        votesCount: 0,
      },
    });
    events.push({
      type: 'voting:closed',
      payload: {
        assignmentId: assignment.id,
        participantId: assignment.participantId,
        score: 0,
        votesCount: 0,
      },
    });

    closeCurrentTurn(state, events, context);
    return { state, events };
  }

  const challenge = state.challenges.find(
    (item) => item.id === assignment.challengeId,
  );
  state.session.phase = 'VOTING';

  bumpVersion(state);
  events.push({
    type: 'voting:started',
    payload: {
      assignmentId: assignment.id,
      participantId: assignment.participantId,
      challengeTitle: challenge?.title ?? '',
      votesRequired: voterIds.length,
      startedAt: new Date().toISOString(),
    },
  });

  return { state, events };
}

function submitVote(
  state: GameState,
  action: Extract<GameAction, { type: 'VOTE_SUBMIT' }>,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'VOTING');

  const assignment = findActiveAssignment(state);
  if (
    !assignment ||
    assignment.status !== 'ASSIGNED' ||
    assignment.voterIds === null
  ) {
    throw new GameError('INVALID_ASSIGNMENT', 'La votación no está vigente.');
  }

  if (!Number.isInteger(action.score) || action.score < 1 || action.score > 10) {
    throw new GameError(
      'INVALID_SCORE',
      'La calificación debe ser un entero entre 1 y 10.',
    );
  }

  if (action.voterId === assignment.participantId) {
    throw new GameError('SELF_VOTE', 'No puedes calificarte a ti mismo.');
  }

  if (!assignment.voterIds.includes(action.voterId)) {
    throw new GameError(
      'NOT_ELIGIBLE_VOTER',
      'No estás habilitado para votar en esta participación.',
    );
  }

  const alreadyVoted = state.votes.some(
    (vote) =>
      vote.assignmentId === assignment.id &&
      vote.voterParticipantId === action.voterId,
  );
  if (alreadyVoted) {
    return { state, events };
  }

  state.votes.push({
    assignmentId: assignment.id,
    voterParticipantId: action.voterId,
    score: action.score,
  });

  const votesReceived = state.votes.filter(
    (vote) => vote.assignmentId === assignment.id,
  ).length;

  bumpVersion(state);
  events.push({
    type: 'vote:submitted',
    payload: {
      assignmentId: assignment.id,
      voterParticipantId: action.voterId,
      votesReceived,
      votesRequired: assignment.voterIds.length,
    },
  });

  return { state, events };
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function closeVoting(
  state: GameState,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'VOTING');

  const assignment = findActiveAssignment(state);
  if (
    !assignment ||
    assignment.status !== 'ASSIGNED' ||
    assignment.voterIds === null
  ) {
    throw new GameError('INVALID_ASSIGNMENT', 'La votación no está vigente.');
  }

  const votes = state.votes.filter((vote) => vote.assignmentId === assignment.id);
  const pending = assignment.voterIds.some(
    (voterId) =>
      !votes.some((vote) => vote.voterParticipantId === voterId),
  );
  if (pending) {
    throw new GameError(
      'PENDING_VOTES',
      'Aún hay votos pendientes para cerrar la votación.',
    );
  }

  const votesCount = votes.length;
  const score =
    votesCount === 0
      ? 0
      : roundToTwoDecimals(
          votes.reduce((total, vote) => total + vote.score, 0) / votesCount,
        );

  assignment.status = 'COMPLETED';
  assignment.score = score;
  assignment.votesCount = votesCount;

  bumpVersion(state);
  events.push({
    type: 'challenge:completed',
    payload: {
      assignmentId: assignment.id,
      participantId: assignment.participantId,
      challengeId: assignment.challengeId,
      score,
      votesCount,
    },
  });
  events.push({
    type: 'voting:closed',
    payload: {
      assignmentId: assignment.id,
      participantId: assignment.participantId,
      score,
      votesCount,
    },
  });

  closeCurrentTurn(state, events, context);
  return { state, events };
}

function cancelParticipation(
  state: GameState,
  reason: string,
  context: EngineContext,
  events: EngineEvent[],
): EngineResult {
  ensurePlaying(state);
  assertPhase(state, 'VOTING');

  const normalizedReason = reason.trim();
  if (!normalizedReason) {
    throw new GameError(
      'INVALID_REASON',
      'La anulación requiere un motivo.',
    );
  }

  const assignment = findActiveAssignment(state);
  if (!assignment || assignment.status !== 'ASSIGNED') {
    throw new GameError('INVALID_ASSIGNMENT', 'La participación no está vigente.');
  }

  assignment.status = 'ANNULLED';
  assignment.cancelReason = normalizedReason;
  assignment.score = null;
  assignment.votesCount = null;

  bumpVersion(state);
  events.push({
    type: 'participation:annulled',
    payload: {
      assignmentId: assignment.id,
      participantId: assignment.participantId,
      reason: normalizedReason,
    },
  });

  closeCurrentTurn(state, events, context);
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

function annulActiveParticipation(
  state: GameState,
  reason: string,
  context: EngineContext,
  events: EngineEvent[],
): void {
  const assignment = findActiveAssignment(state);
  if (!assignment || assignment.status !== 'ASSIGNED') {
    return;
  }

  assignment.status = 'ANNULLED';
  assignment.cancelReason = reason;
  assignment.score = null;
  assignment.votesCount = null;

  events.push({
    type: 'participation:annulled',
    payload: {
      assignmentId: assignment.id,
      participantId: assignment.participantId,
      reason,
    },
  });

  closeCurrentTurn(state, events, context);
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
    const activeAssignment = findActiveAssignment(state);

    if (state.session.phase === 'VOTING') {
      // La lista de votantes queda fija: solo se anula si el evaluado se desactiva.
      if (
        activeAssignment?.status === 'ASSIGNED' &&
        activeAssignment.participantId === participant.id
      ) {
        annulActiveParticipation(
          state,
          'Participante desactivado',
          context,
          events,
        );
      }
    } else if (
      activeAssignment?.status === 'ASSIGNED' &&
      activeAssignment.participantId === participant.id
    ) {
      // La participación en curso se anula y el turno avanza.
      annulActiveParticipation(
        state,
        'Participante desactivado',
        context,
        events,
      );
    } else if (holder?.id === participant.id) {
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
      const turnId = activation?.turnId;
      if (activation?.status === 'ACTIVE') {
        activation.status = 'COMPLETED';
      }
      cancelActiveAssignment(state, events);
      state.session.currentTurnActivationId = null;
      state.session.selectedParticipantId = null;

      if (turnId) {
        advanceTurn(state, turnId, context, events);
      } else {
        finishGame(state, events);
      }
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
    case 'VOTE_SUBMIT':
      return submitVote(state, action, events);
    case 'CLOSE_VOTING':
      return closeVoting(state, context, events);
    case 'CANCEL_PARTICIPATION':
      return cancelParticipation(state, action.reason, context, events);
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

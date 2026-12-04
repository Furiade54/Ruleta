import { describe, expect, it } from 'vitest';
import { GameError } from './errors';
import { reduce, type EngineContext, type EngineResult } from './engine';
import {
  eligibleParticipants,
  getTurnHolder,
  hasConsumedParticipation,
} from './rules';
import type { GameState } from './types';

function createContext(seedId = 0): EngineContext {
  let nextId = seedId;
  return {
    newId: () => `id-${(nextId += 1)}`,
    rng: { nextInt: () => 0 },
  };
}

function makeState(options?: {
  participants?: string[];
  challenges?: string[];
  totalRounds?: number;
}): GameState {
  const participants = options?.participants ?? ['p1', 'p2', 'p3'];
  const challenges = options?.challenges ?? ['c1', 'c2', 'c3'];

  return {
    session: {
      id: 'session-1',
      status: 'READY',
      phase: null,
      currentTurnActivationId: null,
      selectedParticipantId: null,
      activeChallengeAssignmentId: null,
      version: 0,
      totalRounds: options?.totalRounds ?? 1,
      currentRound: 1,
      roundEligibleIds: null,
    },
    participants: participants.map((id) => ({
      id,
      name: id.toUpperCase(),
      isActive: true,
    })),
    turns: [],
    activations: [],
    assignments: [],
    challenges: challenges.map((id) => ({
      id,
      title: `Reto ${id}`,
      category: null,
      isActive: true,
    })),
    votes: [],
  };
}

function apply(
  state: GameState,
  action: Parameters<typeof reduce>[1],
  context: EngineContext,
): EngineResult {
  return reduce(state, action, context);
}

function castVotes(
  state: GameState,
  context: EngineContext,
  score = 8,
): GameState {
  if (state.session.phase !== 'VOTING') {
    return state;
  }

  const assignment = state.assignments.find(
    (item) => item.id === state.session.activeChallengeAssignmentId,
  );
  let current = state;

  for (const voterId of assignment?.voterIds ?? []) {
    current = apply(
      current,
      { type: 'VOTE_SUBMIT', voterId, score },
      context,
    ).state;
  }

  return current;
}

function closeVoting(state: GameState, context: EngineContext): GameState {
  if (state.session.phase !== 'VOTING') {
    return state;
  }
  return apply(state, { type: 'CLOSE_VOTING' }, context).state;
}

function completeTurn(state: GameState, context: EngineContext): GameState {
  let current = state;

  if (current.session.phase === 'SPIN_PARTICIPANTS') {
    current = apply(
      current,
      { type: 'SPIN_PARTICIPANTS', actorId: getTurnHolder(current)?.id ?? '' },
      context,
    ).state;
  }

  if (current.session.phase === 'SPIN_CHALLENGE') {
    current = apply(
      current,
      { type: 'SPIN_CHALLENGE', actorId: current.session.selectedParticipantId ?? '' },
      context,
    ).state;
  }

  current = apply(
    current,
    {
      type: 'RESOLVE_CHALLENGE',
      assignmentId: current.session.activeChallengeAssignmentId ?? '',
      resolution: 'COMPLETED',
    },
    context,
  ).state;

  current = castVotes(current, context);
  return closeVoting(current, context);
}

describe('motor de juego', () => {
  it('inicia el juego creando una posición por participante y la primera activación', () => {
    const state = makeState();
    const result = apply(state, { type: 'START_GAME' }, createContext());

    expect(result.state.session.status).toBe('PLAYING');
    expect(result.state.session.phase).toBe('SPIN_PARTICIPANTS');
    expect(result.state.session.version).toBe(1);
    expect(result.state.turns).toHaveLength(3);
    expect(result.state.activations).toHaveLength(1);
    expect(result.state.activations[0].status).toBe('ACTIVE');
    expect(result.state.session.roundEligibleIds).toEqual(['p1', 'p2', 'p3']);
    expect(getTurnHolder(result.state)?.id).toBe('p1');
    expect(result.events.map((event) => event.type)).toEqual([
      'game:started',
      'turn:activated',
    ]);
  });

  it('no permite iniciar con menos de dos participantes activos', () => {
    const state = makeState({ participants: ['p1'] });

    expect(() => apply(state, { type: 'START_GAME' }, createContext())).toThrow(
      GameError,
    );
  });

  it('no permite iniciar sin retos activos', () => {
    const state = makeState({ challenges: [] });

    expect(() => apply(state, { type: 'START_GAME' }, createContext())).toThrow(
      GameError,
    );
  });

  it('excluye al titular del turno de la selección de participantes', () => {
    const started = apply(makeState(), { type: 'START_GAME' }, createContext());
    const result = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      createContext(100),
    );

    expect(result.state.session.selectedParticipantId).toBe('p2');
    expect(result.state.session.phase).toBe('SPIN_CHALLENGE');
  });

  it('con dos participantes selecciona al otro de forma determinista', () => {
    const started = apply(
      makeState({ participants: ['p1', 'p2'] }),
      { type: 'START_GAME' },
      createContext(),
    );
    const result = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      createContext(200),
    );

    expect(result.state.session.selectedParticipantId).toBe('p2');
  });

  it('al completar un reto abre la votación y la lista de votantes queda fija', () => {
    const context = createContext(300);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );

    const assignmentId = spunChallenge.state.session.activeChallengeAssignmentId;
    expect(assignmentId).toBeTruthy();

    const resolved = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: assignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    const assignment = resolved.state.assignments.find(
      (item) => item.id === assignmentId,
    );
    expect(assignment?.status).toBe('ASSIGNED');
    expect(assignment?.voterIds).toEqual(['p1', 'p3']);
    expect(resolved.state.session.phase).toBe('VOTING');
    expect(resolved.events.map((event) => event.type)).toContain(
      'voting:started',
    );
  });

  it('calcula el promedio con dos decimales y cierra la votación', () => {
    const context = createContext(350);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const resolved = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: spunChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    const withFirstVote = apply(
      resolved.state,
      { type: 'VOTE_SUBMIT', voterId: 'p1', score: 9 },
      context,
    ).state;
    const withSecondVote = apply(
      withFirstVote,
      { type: 'VOTE_SUBMIT', voterId: 'p3', score: 7 },
      context,
    ).state;
    const closed = apply(withSecondVote, { type: 'CLOSE_VOTING' }, context);

    const assignment = closed.state.assignments.find(
      (item) => item.id === withSecondVote.session.activeChallengeAssignmentId,
    );
    expect(assignment?.status).toBe('COMPLETED');
    expect(assignment?.score).toBe(8);
    expect(assignment?.votesCount).toBe(2);
    expect(closed.events.map((event) => event.type)).toContain('voting:closed');
    expect(hasConsumedParticipation(closed.state, 'p2')).toBe(true);
    expect(getTurnHolder(closed.state)?.id).toBe('p2');
  });

  it('rechaza cerrar la votación con votos pendientes', () => {
    const context = createContext(360);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const resolved = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: spunChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    expect(() =>
      apply(resolved.state, { type: 'CLOSE_VOTING' }, context),
    ).toThrowError(/pendientes/);
  });

  it('impide autovoto y notas fuera de rango', () => {
    const context = createContext(370);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const resolved = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: spunChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    try {
      apply(resolved.state, { type: 'VOTE_SUBMIT', voterId: 'p2', score: 8 }, context);
      throw new Error('El autovoto debía fallar.');
    } catch (error) {
      expect(error).toBeInstanceOf(GameError);
      expect((error as GameError).code).toBe('SELF_VOTE');
    }

    try {
      apply(resolved.state, { type: 'VOTE_SUBMIT', voterId: 'p1', score: 11 }, context);
      throw new Error('La nota inválida debía fallar.');
    } catch (error) {
      expect(error).toBeInstanceOf(GameError);
      expect((error as GameError).code).toBe('INVALID_SCORE');
    }
  });

  it('la anulación no puntúa y consume la participación de la ronda', () => {
    const context = createContext(380);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const resolved = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: spunChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    const annulled = apply(
      resolved.state,
      { type: 'CANCEL_PARTICIPATION', reason: 'El invitado se retiró' },
      context,
    );

    const assignment = annulled.state.assignments.find(
      (item) => item.id === resolved.state.session.activeChallengeAssignmentId,
    );
    expect(assignment?.status).toBe('ANNULLED');
    expect(assignment?.score).toBeNull();
    expect(assignment?.cancelReason).toBe('El invitado se retiró');
    expect(hasConsumedParticipation(annulled.state, 'p2')).toBe(true);
    expect(
      annulled.events.map((event) => event.type),
    ).toContain('participation:annulled');
  });

  it('un reto saltado no abre votación y consume la participación', () => {
    const context = createContext(390);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const skipped = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: spunChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'SKIPPED',
      },
      context,
    );

    const assignment = skipped.state.assignments.find(
      (item) => item.id === spunChallenge.state.session.activeChallengeAssignmentId,
    );
    expect(assignment?.status).toBe('SKIPPED');
    expect(assignment?.score).toBeNull();
    expect(skipped.state.session.phase).not.toBe('VOTING');
    expect(hasConsumedParticipation(skipped.state, 'p2')).toBe(true);
  });

  it('un reto cancelado no afecta la elegibilidad y la reasignación mantiene el turno', () => {
    const context = createContext(400);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );

    const assignmentId = spunChallenge.state.session.activeChallengeAssignmentId!;
    const reassigned = apply(
      spunChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId,
        resolution: 'REASSIGN',
        challengeId: 'c2',
      },
      context,
    );

    const previous = reassigned.state.assignments.find(
      (item) => item.id === assignmentId,
    );
    const active = reassigned.state.assignments.find(
      (item) => item.id === reassigned.state.session.activeChallengeAssignmentId,
    );

    expect(previous?.status).toBe('CANCELLED');
    expect(active?.status).toBe('ASSIGNED');
    expect(active?.challengeId).toBe('c2');
    expect(reassigned.state.session.selectedParticipantId).toBe('p2');
    expect(
      eligibleParticipants(reassigned.state).map((participant) => participant.id),
    ).toContain('p2');
  });

  it('el último elegible pasa directo a la ruleta de retos y al completar finaliza', () => {
    const context = createContext(500);
    const started = apply(
      makeState({ participants: ['p1', 'p2'] }),
      { type: 'START_GAME' },
      context,
    );
    const firstTurn = completeTurn(started.state, context);

    expect(firstTurn.session.phase).toBe('SPIN_CHALLENGE');
    expect(firstTurn.session.selectedParticipantId).toBe('p1');

    const finished = completeTurn(firstTurn, context);

    expect(finished.session.status).toBe('FINISHED');
    expect(finished.session.phase).toBeNull();
    expect(finished.votes.every((vote) => vote.score === 8)).toBe(true);
  });

  it('completa una ronda cuando todos participaron y comienza la siguiente', () => {
    const context = createContext(900);
    const started = apply(
      makeState({ participants: ['p1', 'p2'], totalRounds: 2 }),
      { type: 'START_GAME' },
      context,
    );

    expect(started.state.session.currentRound).toBe(1);

    const afterFirstTurn = completeTurn(started.state, context);
    expect(afterFirstTurn.session.currentRound).toBe(1);
    expect(afterFirstTurn.session.phase).toBe('SPIN_CHALLENGE');

    const afterSecondTurn = completeTurn(afterFirstTurn, context);
    expect(afterSecondTurn.session.status).toBe('PLAYING');
    expect(afterSecondTurn.session.currentRound).toBe(2);
    expect(afterSecondTurn.session.phase).toBe('SPIN_PARTICIPANTS');
    expect(afterSecondTurn.session.roundEligibleIds).toEqual(['p1', 'p2']);
    expect(
      afterSecondTurn.activations.some(
        (activation) => activation.roundNumber === 2,
      ),
    ).toBe(true);
  });

  it('finaliza el juego al agotar las rondas configuradas', () => {
    const context = createContext(950);
    const started = apply(
      makeState({ participants: ['p1', 'p2'], totalRounds: 2 }),
      { type: 'START_GAME' },
      context,
    );

    const roundOne = completeTurn(completeTurn(started.state, context), context);
    expect(roundOne.session.currentRound).toBe(2);

    const roundTwo = completeTurn(completeTurn(roundOne, context), context);
    expect(roundTwo.session.status).toBe('FINISHED');
    expect(roundTwo.session.phase).toBeNull();
    expect(roundTwo.session.currentRound).toBe(2);
  });

  it('la pausa bloquea votos y giros, y reanudar conserva la fase', () => {
    const context = createContext(600);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const paused = apply(started.state, { type: 'PAUSE' }, context);

    expect(paused.state.session.status).toBe('PAUSED');

    try {
      apply(paused.state, { type: 'SPIN_PARTICIPANTS', actorId: 'p1' }, context);
      throw new Error('El giro debía fallar.');
    } catch (error) {
      expect(error).toBeInstanceOf(GameError);
      expect((error as GameError).code).toBe('GAME_NOT_PLAYING');
    }

    const resumed = apply(paused.state, { type: 'RESUME' }, context);
    expect(resumed.state.session.status).toBe('PLAYING');
    expect(resumed.state.session.phase).toBe('SPIN_PARTICIPANTS');
  });

  it('desactivar al participante seleccionado anula su participación y avanza el turno', () => {
    const context = createContext(700);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const spunParticipants = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const spunChallenge = apply(
      spunParticipants.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const assignmentId = spunChallenge.state.session.activeChallengeAssignmentId!;

    const deactivated = apply(
      spunChallenge.state,
      { type: 'DEACTIVATE_PARTICIPANT', participantId: 'p2' },
      context,
    );

    const assignment = deactivated.state.assignments.find(
      (item) => item.id === assignmentId,
    );
    expect(assignment?.status).toBe('ANNULLED');
    expect(deactivated.state.session.selectedParticipantId).toBeNull();
    expect(
      deactivated.state.participants.find((item) => item.id === 'p2')?.isActive,
    ).toBe(false);
    expect(
      deactivated.state.activations.some(
        (activation) =>
          activation.turnId ===
            deactivated.state.turns.find((turn) => turn.participantId === 'p2')
              ?.id && activation.status === 'SKIPPED',
      ),
    ).toBe(true);
    expect(getTurnHolder(deactivated.state)?.id).toBe('p3');
  });

  it('desactivar al titular avanza el turno y cancela su activación', () => {
    const context = createContext(800);
    const started = apply(makeState(), { type: 'START_GAME' }, context);
    const oldActivationId = started.state.session.currentTurnActivationId;

    const deactivated = apply(
      started.state,
      { type: 'DEACTIVATE_PARTICIPANT', participantId: 'p1' },
      context,
    );

    const oldActivation = deactivated.state.activations.find(
      (activation) => activation.id === oldActivationId,
    );
    expect(oldActivation?.status).toBe('CANCELLED');
    expect(getTurnHolder(deactivated.state)?.id).toBe('p2');
    expect(deactivated.state.session.phase).toBe('SPIN_PARTICIPANTS');
  });

  it('registra SKIPPED el turno de un participante inactivo y cierra la ronda', () => {
    const context = createContext(1000);
    let state = apply(makeState(), { type: 'START_GAME' }, context).state;
    state = apply(
      state,
      { type: 'DEACTIVATE_PARTICIPANT', participantId: 'p3' },
      context,
    ).state;

    const first = completeTurn(state, context);
    const second = completeTurn(first, context);

    const skippedActivation = second.activations.find(
      (activation) =>
        activation.turnId ===
          second.turns.find((turn) => turn.participantId === 'p3')?.id &&
        activation.status === 'SKIPPED',
    );
    expect(skippedActivation).toBeTruthy();
    expect(second.session.status).toBe('FINISHED');
    expect(hasConsumedParticipation(second, 'p3')).toBe(true);
    expect(
      second.assignments.some((assignment) => assignment.participantId === 'p3'),
    ).toBe(false);
  });

  it('no reincorpora en la ronda actual a quien se reactiva tras su turno omitido', () => {
    const context = createContext(1100);
    let state = apply(
      makeState({ totalRounds: 2 }),
      { type: 'START_GAME' },
      context,
    ).state;
    state = apply(
      state,
      { type: 'DEACTIVATE_PARTICIPANT', participantId: 'p3' },
      context,
    ).state;

    state = completeTurn(state, context);
    state = completeTurn(state, context);

    // La ronda 1 cerró con p3 omitido; la ronda 2 comienza sin p3 en el roster.
    expect(state.session.currentRound).toBe(2);
    expect(state.session.roundEligibleIds).toEqual(['p1', 'p2']);

    state = apply(
      state,
      { type: 'REACTIVATE_PARTICIPANT', participantId: 'p3' },
      context,
    ).state;

    expect(state.session.roundEligibleIds).toEqual(['p1', 'p2']);
    expect(
      eligibleParticipants(state).map((participant) => participant.id),
    ).not.toContain('p3');
  });
});

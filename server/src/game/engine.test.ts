import { describe, expect, it } from 'vitest';
import { GameError } from './errors';
import { reduce, type EngineContext, type EngineResult } from './engine';
import { eligibleParticipants, getTurnHolder } from './rules';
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
  };
}

function apply(
  state: GameState,
  action: Parameters<typeof reduce>[1],
  context: EngineContext,
): EngineResult {
  return reduce(state, action, context);
}

function playTurn(state: GameState, context: EngineContext): GameState {
  let current = state;

  if (current.session.phase === 'SPIN_PARTICIPANTS') {
    const holder = getTurnHolder(current);
    current = apply(
      current,
      { type: 'SPIN_PARTICIPANTS', actorId: holder?.id ?? '' },
      context,
    ).state;
  }

  const selectedId = current.session.selectedParticipantId;
  current = apply(
    current,
    { type: 'SPIN_CHALLENGE', actorId: selectedId ?? '' },
    context,
  ).state;

  return apply(
    current,
    {
      type: 'RESOLVE_CHALLENGE',
      assignmentId: current.session.activeChallengeAssignmentId ?? '',
      resolution: 'COMPLETED',
    },
    context,
  ).state;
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

  it('asigna un reto y al completarlo retira la elegibilidad y avanza el turno', () => {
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
    expect(assignment?.status).toBe('COMPLETED');
    expect(
      eligibleParticipants(resolved.state).map((participant) => participant.id),
    ).not.toContain('p2');
    expect(resolved.state.session.phase).toBe('SPIN_PARTICIPANTS');
    expect(getTurnHolder(resolved.state)?.id).toBe('p2');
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
    const firstSpin = apply(
      started.state,
      { type: 'SPIN_PARTICIPANTS', actorId: 'p1' },
      context,
    );
    const firstChallenge = apply(
      firstSpin.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p2' },
      context,
    );
    const firstResolved = apply(
      firstChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: firstChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    expect(firstResolved.state.session.phase).toBe('SPIN_CHALLENGE');
    expect(firstResolved.state.session.selectedParticipantId).toBe('p1');

    const lastChallenge = apply(
      firstResolved.state,
      { type: 'SPIN_CHALLENGE', actorId: 'p1' },
      context,
    );
    const finished = apply(
      lastChallenge.state,
      {
        type: 'RESOLVE_CHALLENGE',
        assignmentId: lastChallenge.state.session.activeChallengeAssignmentId!,
        resolution: 'COMPLETED',
      },
      context,
    );

    expect(finished.state.session.status).toBe('FINISHED');
    expect(finished.state.session.phase).toBeNull();
    expect(finished.events.map((event) => event.type)).toContain('game:finished');
  });

  it('completa una ronda cuando todos participaron y comienza la siguiente', () => {
    const context = createContext(900);
    const started = apply(
      makeState({ participants: ['p1', 'p2'], totalRounds: 2 }),
      { type: 'START_GAME' },
      context,
    );

    expect(started.state.session.currentRound).toBe(1);

    const afterFirstTurn = playTurn(started.state, context);
    expect(afterFirstTurn.session.currentRound).toBe(1);
    expect(afterFirstTurn.session.phase).toBe('SPIN_CHALLENGE');

    const afterSecondTurn = playTurn(afterFirstTurn, context);
    expect(afterSecondTurn.session.status).toBe('PLAYING');
    expect(afterSecondTurn.session.currentRound).toBe(2);
    expect(afterSecondTurn.session.phase).toBe('SPIN_PARTICIPANTS');
    expect(
      eligibleParticipants(afterSecondTurn).map((participant) => participant.id),
    ).toEqual(['p1', 'p2']);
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

    const roundOne = playTurn(playTurn(started.state, context), context);
    expect(roundOne.session.currentRound).toBe(2);

    const roundTwo = playTurn(playTurn(roundOne, context), context);
    expect(roundTwo.session.status).toBe('FINISHED');
    expect(roundTwo.session.phase).toBeNull();
    expect(roundTwo.session.currentRound).toBe(2);
  });

  it('la pausa bloquea giros y reanudar conserva la fase', () => {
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

  it('desactivar al participante seleccionado cancela su asignación y vuelve a la ruleta', () => {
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
    expect(assignment?.status).toBe('CANCELLED');
    expect(deactivated.state.session.selectedParticipantId).toBeNull();
    expect(deactivated.state.session.phase).toBe('SPIN_PARTICIPANTS');
    expect(
      deactivated.state.participants.find((item) => item.id === 'p2')?.isActive,
    ).toBe(false);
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
});

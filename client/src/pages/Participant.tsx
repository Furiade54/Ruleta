import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { SOCKET_EVENTS, type SessionSnapshot } from '@ruleta/shared';
import { getSessionSnapshot } from '../services/api';
import { connectToSession } from '../services/socket';
import { loadParticipant } from '../services/storage';

function getStatusMessage(
  snapshot: SessionSnapshot | null,
  participantId: string | undefined,
): string {
  if (!snapshot) {
    return 'Conectando con la sesión…';
  }

  switch (snapshot.session.status) {
    case 'WAITING':
      return 'Esperando a que se unan más participantes.';
    case 'READY':
      return 'Todo listo. Espera a que el organizador inicie el juego.';
    case 'PAUSED':
      return 'El juego está pausado.';
    case 'FINISHED':
      return 'El juego terminó. ¡Gracias por participar!';
    case 'PLAYING':
      if (snapshot.session.phase === 'VOTING') {
        return 'Votación en curso: califica al participante desde tu celular.';
      }
      if (snapshot.selectedParticipantId === participantId) {
        return '¡Fuiste seleccionado! Es momento de girar la ruleta de retos.';
      }
      if (snapshot.turnHolderId === participantId) {
        return 'Es tu turno: gira la ruleta de participantes.';
      }
      return 'Espera tu turno.';
    default:
      return '';
  }
}

export default function Participant() {
  const { code } = useParams<{ code: string }>();
  const sessionCode = code?.toUpperCase();
  const stored = sessionCode ? loadParticipant(sessionCode) : null;
  const participantId = stored?.participantId;
  const participantToken = stored?.token;

  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [selectedScore, setSelectedScore] = useState<number | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const votingAssignmentId = snapshot?.voting?.assignmentId ?? null;

  useEffect(() => {
    setSelectedScore(null);
  }, [votingAssignmentId]);

  const refresh = useCallback(async () => {
    if (!sessionCode) {
      return;
    }
    try {
      const next = await getSessionSnapshot(sessionCode);
      setSnapshot(next);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'No se pudo cargar la sesión.',
      );
    }
  }, [sessionCode]);

  useEffect(() => {
    if (!sessionCode || !participantToken) {
      return;
    }

    let active = true;
    let socket: Socket | null = null;
    const onUpdate = () => {
      void refresh();
    };

    connectToSession({
      code: sessionCode,
      role: 'participant',
      participantToken,
    })
      .then((connection) => {
        if (!active) {
          connection.socket.disconnect();
          return;
        }
        socket = connection.socket;
        socketRef.current = connection.socket;
        setSnapshot(connection.snapshot);
        socket.on(SOCKET_EVENTS.participantRegistered, onUpdate);
        socket.on(SOCKET_EVENTS.participantUpdated, onUpdate);
        socket.on(SOCKET_EVENTS.gameUpdated, onUpdate);
        socket.on(SOCKET_EVENTS.stateSync, (next: SessionSnapshot) =>
          setSnapshot(next),
        );
      })
      .catch((caught) => {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'No se pudo conectar con la sesión.',
          );
        }
      });

    void refresh();

    return () => {
      active = false;
      socketRef.current = null;
      socket?.disconnect();
    };
  }, [sessionCode, participantToken, refresh]);

  async function handleSpin() {
    const socket = socketRef.current;
    if (!socket || !participantId) {
      return;
    }

    const canSpinChallengeNow =
      snapshot?.session.status === 'PLAYING' &&
      snapshot.session.phase === 'SPIN_CHALLENGE' &&
      snapshot.selectedParticipantId === participantId;

    setActionBusy(true);
    setActionError(null);

    await new Promise<void>((resolve) => {
      socket.emit(
        canSpinChallengeNow
          ? SOCKET_EVENTS.challengeSpin
          : SOCKET_EVENTS.wheelSpin,
        { operationId: crypto.randomUUID() },
        (response: {
          ok: boolean;
          data?: { snapshot: SessionSnapshot };
          error?: { code: string; message: string };
        }) => {
          setActionBusy(false);
          if (!response.ok) {
            setActionError(
              response.error?.message ?? 'No se pudo ejecutar el giro.',
            );
            resolve();
            return;
          }
          if (response.data?.snapshot) {
            setSnapshot(response.data.snapshot);
          }
          resolve();
        },
      );
    });
  }

  async function handleVote() {
    const socket = socketRef.current;
    if (!socket || !selectedScore) {
      return;
    }

    setActionBusy(true);
    setActionError(null);

    await new Promise<void>((resolve) => {
      socket.emit(
        SOCKET_EVENTS.voteSubmit,
        { operationId: crypto.randomUUID(), score: selectedScore },
        (response: {
          ok: boolean;
          data?: { snapshot: SessionSnapshot };
          error?: { code: string; message: string };
        }) => {
          setActionBusy(false);
          if (!response.ok) {
            setActionError(
              response.error?.message ?? 'No se pudo registrar el voto.',
            );
            resolve();
            return;
          }
          if (response.data?.snapshot) {
            setSnapshot(response.data.snapshot);
          }
          setSelectedScore(null);
          resolve();
        },
      );
    });
  }

  async function handleToggleParticipation() {
    const socket = socketRef.current;
    const me = snapshot?.participants.find(
      (participant) => participant.id === participantId,
    );
    if (!socket || !me) {
      return;
    }

    setActionBusy(true);
    setActionError(null);

    await new Promise<void>((resolve) => {
      socket.emit(
        SOCKET_EVENTS.participantSetActive,
        { isActive: !me.isActive },
        (response: {
          ok: boolean;
          data?: { snapshot: SessionSnapshot };
          error?: { code: string; message: string };
        }) => {
          setActionBusy(false);
          if (!response.ok) {
            setActionError(
              response.error?.message ??
                'No se pudo cambiar tu participación.',
            );
            resolve();
            return;
          }
          if (response.data?.snapshot) {
            setSnapshot(response.data.snapshot);
          }
          resolve();
        },
      );
    });
  }

  if (!stored) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-950 px-6 text-center">
        <h1 className="text-3xl font-black text-white">No estás inscrito</h1>
        <p className="max-w-sm text-slate-400">
          Abre el enlace de inscripción de la sesión {sessionCode} para ingresar
          tu nombre.
        </p>
        <Link
          to={`/join/${sessionCode ?? ''}`}
          className="rounded-2xl bg-amber-400 px-6 py-3 font-black text-slate-950"
        >
          Ir a la inscripción
        </Link>
      </main>
    );
  }

  const self = snapshot?.participants.find(
    (participant) => participant.id === participantId,
  );
  const message = getStatusMessage(snapshot, participantId);
  const canSpinParticipants =
    snapshot?.session.status === 'PLAYING' &&
    snapshot.session.phase === 'SPIN_PARTICIPANTS' &&
    snapshot.turnHolderId === participantId;
  const canSpinChallenge =
    snapshot?.session.status === 'PLAYING' &&
    snapshot.session.phase === 'SPIN_CHALLENGE' &&
    snapshot.selectedParticipantId === participantId;
  const canSpin = canSpinParticipants || canSpinChallenge;
  const voting = snapshot?.voting ?? null;
  const isEvaluated = Boolean(
    voting && voting.participantId === participantId,
  );
  const myVoter = voting?.voters.find(
    (voter) => voter.participantId === participantId,
  );
  const hasVoted = Boolean(myVoter?.hasVoted);
  const canVote = Boolean(
    voting &&
      snapshot?.session.status === 'PLAYING' &&
      snapshot.session.phase === 'VOTING' &&
      myVoter &&
      !myVoter.hasVoted &&
      !isEvaluated,
  );
  const myRanking = snapshot?.rankings.overall.find(
    (entry) => entry.participantId === participantId,
  );
  const canChooseParticipation =
    snapshot?.session.status === 'FINISHED' ||
    snapshot?.session.status === 'READY';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-slate-950 px-6 py-12 text-center">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">
          Sesión {sessionCode}
        </p>
        <h1 className="mt-3 text-4xl font-black text-white">
          {self?.name ?? stored.name}
        </h1>
        <p className="mt-3 max-w-sm text-slate-400">{message}</p>
      </div>

      {canChooseParticipation ? (
        <section className="w-full max-w-sm rounded-3xl border border-emerald-300/20 bg-emerald-400/5 p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200">
            Próximo juego
          </p>
          <p className="mt-2 text-sm text-slate-300">
            {snapshot?.session.status === 'FINISHED'
              ? 'El juego terminó. Puedes quedarte para una nueva partida o retirarte.'
              : 'El organizador está preparando el próximo juego.'}
          </p>
          <p className="mt-3 text-lg font-bold text-white">
            {self?.isActive
              ? 'Participarás en el próximo juego.'
              : 'No participarás en el próximo juego.'}
          </p>
          <button
            type="button"
            onClick={() => void handleToggleParticipation()}
            disabled={actionBusy}
            className={`mt-3 w-full rounded-2xl px-5 py-3 text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-40 ${
              self?.isActive
                ? 'border border-rose-300/30 text-rose-200 hover:bg-rose-400/10'
                : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
            }`}
          >
            {self?.isActive ? 'No participaré' : 'Sí, participaré'}
          </button>
        </section>
      ) : null}

      {voting ? (
        <section className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">
            Votación en curso
          </p>
          <p className="mt-3 text-2xl font-black text-white">
            {voting.participantName}
          </p>
          <p className="mt-1 text-lg font-bold text-amber-200">
            {voting.challengeTitle}
          </p>

          {isEvaluated ? (
            <p className="mt-6 rounded-2xl border border-amber-300/30 bg-amber-400/10 p-4 text-sm text-amber-100">
              No puedes votarte a ti mismo. Espera la calificación de los demás.
            </p>
          ) : hasVoted ? (
            <p className="mt-6 rounded-2xl border border-emerald-300/30 bg-emerald-400/10 p-4 text-sm text-emerald-100">
              Voto registrado. Esperando a los demás…
            </p>
          ) : canVote ? (
            <div className="mt-6">
              <p className="text-sm font-semibold text-slate-300">
                ¿Cuántas estrellas le das?
              </p>
              <div className="mt-3 grid grid-cols-5 gap-2">
                {Array.from({ length: 10 }, (_, index) => index + 1).map(
                  (value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setSelectedScore(value)}
                      className={`flex h-14 flex-col items-center justify-center rounded-2xl border text-lg font-black transition ${
                        selectedScore !== null && value <= selectedScore
                          ? 'border-amber-300 bg-amber-400/20 text-amber-200'
                          : 'border-white/10 bg-slate-900/60 text-slate-400'
                      }`}
                    >
                      <span className="text-xl leading-none">★</span>
                      <span className="text-[10px] font-semibold">{value}</span>
                    </button>
                  ),
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleVote()}
                disabled={!selectedScore || actionBusy}
                className="mt-4 w-full rounded-2xl bg-amber-400 px-5 py-3 text-base font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {actionBusy
                  ? 'Enviando…'
                  : selectedScore
                    ? `Enviar ${selectedScore} estrellas`
                    : 'Elige una nota'}
              </button>
            </div>
          ) : (
            <p className="mt-6 rounded-2xl border border-white/10 bg-slate-900/60 p-4 text-sm text-slate-300">
              Esperando a que se habilite tu voto…
            </p>
          )}

          <p className="mt-4 text-xs uppercase tracking-[0.2em] text-slate-500">
            {voting.votesReceived} de {voting.votesRequired} votos
          </p>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => void handleSpin()}
          disabled={!canSpin || actionBusy}
          className={`h-44 w-44 rounded-full border-8 text-xl font-black transition ${
            canSpin
              ? 'border-amber-300 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
              : 'border-amber-300/30 bg-amber-400/10 text-amber-200/50'
          } disabled:cursor-not-allowed`}
        >
          {actionBusy
            ? 'Girando…'
            : canSpinChallenge
              ? 'Girar reto'
              : canSpinParticipants
                ? 'Girar ruleta'
                : 'Espera'}
        </button>
      )}

      {myRanking ? (
        <p className="rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-sm text-slate-300">
          Tu puesto: <strong className="text-white">#{myRanking.position}</strong> ·{' '}
          <strong className="text-amber-200">{myRanking.totalPoints}</strong> puntos
          · promedio {myRanking.average}
        </p>
      ) : null}

      <p className="max-w-xs text-xs text-slate-500">
        El servidor habilita el botón solo cuando es tu turno. La autorización
        siempre la valida el backend.
      </p>

      {actionError ? (
        <p className="max-w-sm text-sm text-rose-300">{actionError}</p>
      ) : null}

      <div className="flex items-center gap-2 text-sm text-slate-500">
        <span
          className={`h-2 w-2 rounded-full ${
            snapshot ? 'bg-emerald-400' : 'bg-slate-600'
          }`}
        />
        {snapshot
          ? 'Conectado a la sesión'
          : error ?? 'Conectando con el servidor…'}
      </div>

      {error && snapshot ? (
        <p className="max-w-sm text-xs text-rose-300">{error}</p>
      ) : null}
    </main>
  );
}

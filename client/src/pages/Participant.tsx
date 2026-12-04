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
  const socketRef = useRef<Socket | null>(null);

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

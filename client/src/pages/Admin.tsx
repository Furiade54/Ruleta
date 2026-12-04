import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type ChallengeView,
  type ParticipantView,
  type SessionSnapshot,
} from '@ruleta/shared';
import {
  createChallenge,
  createSession,
  getSessionSnapshot,
  importStoredChallenges,
  setChallengeActive,
  updateSessionRounds,
} from '../services/api';
import { connectToSession } from '../services/socket';
import {
  clearOrganizerSession,
  loadOrganizerSession,
  saveOrganizerSession,
  type OrganizerSession,
} from '../services/storage';

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado.';
}

const statusStyles: Record<string, string> = {
  WAITING: 'bg-amber-400/15 text-amber-200 border-amber-300/30',
  READY: 'bg-emerald-400/15 text-emerald-200 border-emerald-300/30',
  PLAYING: 'bg-sky-400/15 text-sky-200 border-sky-300/30',
  PAUSED: 'bg-orange-400/15 text-orange-200 border-orange-300/30',
  FINISHED: 'bg-slate-400/15 text-slate-300 border-slate-300/30',
};

export default function Admin() {
  const [organizer, setOrganizer] = useState<OrganizerSession | null>(() =>
    loadOrganizerSession(),
  );
  const [sessionName, setSessionName] = useState('Cumpleaños de María Paz');
  const [totalRoundsInput, setTotalRoundsInput] = useState(3);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [challengeTitle, setChallengeTitle] = useState('');
  const [challengeCategory, setChallengeCategory] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [importToken, setImportToken] = useState('');
  const socketRef = useRef<Socket | null>(null);

  const refresh = useCallback(async () => {
    if (!organizer) {
      return;
    }
    try {
      const next = await getSessionSnapshot(organizer.code);
      setSnapshot(next);
      setError(null);
    } catch (caught) {
      setError(toMessage(caught));
    }
  }, [organizer]);

  useEffect(() => {
    if (!organizer) {
      setSnapshot(null);
      return;
    }

    let active = true;
    let socket: Socket | null = null;
    const refreshSilently = () => {
      void refresh();
    };

    connectToSession({
      code: organizer.code,
      role: 'admin',
      organizerToken: organizer.token,
    })
      .then((connection) => {
        if (!active) {
          connection.socket.disconnect();
          return;
        }
        socket = connection.socket;
        socketRef.current = connection.socket;
        setSnapshot(connection.snapshot);
        socket.on(SOCKET_EVENTS.participantRegistered, refreshSilently);
        socket.on(SOCKET_EVENTS.participantUpdated, refreshSilently);
        socket.on(SOCKET_EVENTS.gameUpdated, refreshSilently);
        socket.on(SOCKET_EVENTS.stateSync, (next: SessionSnapshot) =>
          setSnapshot(next),
        );
      })
      .catch((caught) => {
        if (active) {
          setError(toMessage(caught));
        }
      });

    void refresh();

    return () => {
      active = false;
      socketRef.current = null;
      socket?.disconnect();
    };
  }, [organizer, refresh]);

  async function handleCreateSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await createSession(sessionName, totalRoundsInput);
      const stored: OrganizerSession = {
        code: created.session.code,
        name: created.session.name,
        token: created.organizerToken,
      };
      saveOrganizerSession(stored);
      setOrganizer(stored);
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddChallenge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizer || !challengeTitle.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createChallenge(organizer.code, organizer.token, {
        title: challengeTitle,
        category: challengeCategory.trim() || undefined,
      });
      setChallengeTitle('');
      setChallengeCategory('');
      await refresh();
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportStoredChallenges() {
    if (!organizer) {
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const result = await importStoredChallenges(
        organizer.code,
        organizer.token,
      );
      setSnapshot(result.snapshot);
      setNotice(
        result.created > 0
          ? `Se cargaron ${result.created} retos almacenados.`
          : 'Los retos almacenados ya estaban cargados en esta sesión.',
      );
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleChallenge(challenge: ChallengeView) {
    if (!organizer) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setChallengeActive(
        organizer.code,
        organizer.token,
        challenge.id,
        !challenge.isActive,
      );
      await refresh();
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleChangeRounds(delta: number) {
    if (!organizer || !snapshot) {
      return;
    }

    const next = snapshot.session.totalRounds + delta;
    if (next < snapshot.session.currentRound || next > 20) {
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const updated = await updateSessionRounds(
        organizer.code,
        organizer.token,
        next,
      );
      setSnapshot(updated);
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function handleReset() {
    clearOrganizerSession();
    setOrganizer(null);
    setSnapshot(null);
    setError(null);
  }

  function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = importCode.trim().toUpperCase();
    const token = importToken.trim();

    if (!code || !token) {
      setError('Ingresa el código de sesión y el token del organizador.');
      return;
    }

    const stored: OrganizerSession = { code, name: '', token };
    saveOrganizerSession(stored);
    setOrganizer(stored);
    setError(null);
  }

  async function sendAction(
    event: string,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    const socket = socketRef.current;
    if (!socket) {
      setError('La conexión en tiempo real aún no está lista.');
      return;
    }

    setActionBusy(true);
    setError(null);

    await new Promise<void>((resolve) => {
      socket.emit(
        event,
        { operationId: crypto.randomUUID(), ...payload },
        (response: {
          ok: boolean;
          data?: { snapshot: SessionSnapshot };
          error?: { code: string; message: string };
        }) => {
          setActionBusy(false);
          if (!response.ok) {
            setError(
              response.error?.message ?? 'No se pudo ejecutar la acción.',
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

  async function handleStartGame() {
    await sendAction(SOCKET_EVENTS.gameStart);
  }

  async function handlePauseGame() {
    await sendAction(SOCKET_EVENTS.gamePause);
  }

  async function handleResumeGame() {
    await sendAction(SOCKET_EVENTS.gameResume);
  }

  async function handleFinishGame() {
    const confirmed = window.confirm(
      '¿Finalizar la sesión? Esta acción no se puede deshacer.',
    );
    if (confirmed) {
      await sendAction(SOCKET_EVENTS.gameFinish);
    }
  }

  async function handleResolveChallenge(
    resolution: 'COMPLETED' | 'SKIPPED' | 'REASSIGN',
  ) {
    const assignmentId = snapshot?.activeChallenge?.assignmentId;
    if (!assignmentId) {
      return;
    }
    await sendAction(SOCKET_EVENTS.challengeResolve, {
      assignmentId,
      resolution,
    });
  }

  async function handleCloseVoting() {
    await sendAction(SOCKET_EVENTS.votingClose);
  }

  async function handleAnnulParticipation() {
    const reason = window.prompt(
      'Motivo de la anulación (obligatorio):',
      'La votación no pudo completarse',
    );
    if (!reason || !reason.trim()) {
      return;
    }
    await sendAction(SOCKET_EVENTS.participationAnnul, { reason: reason.trim() });
  }

  async function handleRematch() {
    const confirmed = window.confirm(
      '¿Comenzar un nuevo juego con los mismos participantes y retos?\n\nSe borrarán los puntajes y el historial del juego actual. Antes de iniciarlo puedes agregar retos nuevos y quitar o reactivar participantes.',
    );
    if (!confirmed) {
      return;
    }
    await sendAction(SOCKET_EVENTS.gameRematch);
  }

  async function handleToggleParticipant(participant: ParticipantView) {
    await sendAction(SOCKET_EVENTS.participantSetActiveAdmin, {
      participantId: participant.id,
      isActive: !participant.isActive,
    });
  }

  function participantBadge(participant: ParticipantView): {
    label: string;
    className: string;
  } {
    if (!participant.isActive) {
      return {
        label: 'Inactivo',
        className: 'border-slate-400/30 bg-slate-400/10 text-slate-300',
      };
    }
    if (snapshot?.eligibleParticipantIds.includes(participant.id)) {
      return {
        label: 'Elegible',
        className: 'border-emerald-300/30 bg-emerald-400/10 text-emerald-200',
      };
    }
    return {
      label: 'Ya cumplió',
      className: 'border-amber-300/30 bg-amber-400/10 text-amber-200',
    };
  }

  if (!organizer) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 py-12">
        <div className="w-full max-w-md space-y-6">
          <form
            onSubmit={handleCreateSession}
            className="rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl"
          >
            <Link to="/" className="text-sm text-amber-300 hover:text-amber-200">
              ← Volver
            </Link>
            <h1 className="mt-6 text-3xl font-black text-white">Crear sesión</h1>
            <p className="mt-2 text-sm text-slate-400">
              Se generará un código y un enlace de inscripción para compartir con
              los invitados.
            </p>

            <label className="mt-8 block text-sm font-semibold text-slate-200">
              Nombre de la sesión
              <input
                value={sessionName}
                onChange={(event) => setSessionName(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-white outline-none ring-amber-300/50 focus:ring-2"
              />
            </label>

            <label className="mt-4 block text-sm font-semibold text-slate-200">
              Rondas del juego
              <input
                type="number"
                min={1}
                max={20}
                value={totalRoundsInput}
                onChange={(event) =>
                  setTotalRoundsInput(
                    Math.min(20, Math.max(1, Number(event.target.value) || 1)),
                  )
                }
                className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-white outline-none ring-amber-300/50 focus:ring-2"
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">
                Cada ronda termina cuando todos los participantes hayan tenido su
                turno.
              </span>
            </label>

            <button
              type="submit"
              disabled={busy || !sessionName.trim()}
              className="mt-6 w-full rounded-2xl bg-amber-400 px-5 py-4 text-lg font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? 'Creando…' : 'Crear sesión'}
            </button>
          </form>

          <details className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <summary className="cursor-pointer text-sm font-semibold text-slate-200">
              ¿Ya tienes una sesión? Importarla
            </summary>
            <form onSubmit={handleImport} className="mt-4 space-y-3">
              <input
                value={importCode}
                onChange={(event) => setImportCode(event.target.value.toUpperCase())}
                placeholder="Código de sesión"
                className="w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 font-mono text-white outline-none ring-amber-300/50 focus:ring-2"
              />
              <input
                value={importToken}
                onChange={(event) => setImportToken(event.target.value)}
                placeholder="Token del organizador"
                className="w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-white outline-none ring-amber-300/50 focus:ring-2"
              />
              <button
                type="submit"
                className="w-full rounded-2xl border border-white/15 px-5 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                Importar sesión
              </button>
            </form>
          </details>

          {error ? (
            <p className="rounded-2xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
              {error}
            </p>
          ) : null}
        </div>
      </main>
    );
  }

  const participants = snapshot?.participants ?? [];
  const activeChallenges =
    snapshot?.challenges.filter((challenge) => challenge.isActive) ?? [];
  const connectedCount = participants.filter(
    (participant) => participant.connectionStatus === 'connected',
  ).length;
  const status = snapshot?.session.status ?? 'WAITING';
  const turnHolder = participants.find(
    (participant) => participant.id === snapshot?.turnHolderId,
  );
  const selectedParticipant = participants.find(
    (participant) => participant.id === snapshot?.selectedParticipantId,
  );

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link to="/" className="text-sm text-amber-300 hover:text-amber-200">
              ← Inicio
            </Link>
            <h1 className="mt-3 text-4xl font-black text-white">
              {snapshot?.session.name ?? organizer.name ?? organizer.code}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <span className="rounded-full border border-white/15 bg-white/10 px-4 py-1 font-mono text-lg tracking-[0.3em] text-amber-200">
                {organizer.code}
              </span>
              <span
                className={`rounded-full border px-3 py-1 font-semibold ${statusStyles[status] ?? statusStyles.WAITING}`}
              >
                {status}
              </span>
              <span className="text-slate-400">
                {participants.length} inscritos · {connectedCount} conectados
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              to={`/display/${organizer.code}`}
              target="_blank"
              className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
            >
              Abrir pantalla TV ↗
            </Link>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-xl border border-rose-300/30 px-4 py-2 text-sm font-semibold text-rose-200 transition hover:bg-rose-400/10"
            >
              Cerrar sesión
            </button>
          </div>
        </header>

        {error ? (
          <p className="mt-6 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
            {error}
          </p>
        ) : null}

        {notice ? (
          <p className="mt-4 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-4 text-sm text-emerald-200">
            {notice}
          </p>
        ) : null}

        <section className="mt-8 grid gap-4 sm:grid-cols-3">
          <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs uppercase tracking-[0.25em] text-slate-500">
              Participantes
            </p>
            <p className="mt-2 text-4xl font-black text-white">
              {participants.length}
            </p>
          </article>
          <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs uppercase tracking-[0.25em] text-slate-500">
              Elegibles
            </p>
            <p className="mt-2 text-4xl font-black text-white">
              {snapshot?.eligibleParticipantIds.length ?? 0}
            </p>
          </article>
          <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs uppercase tracking-[0.25em] text-slate-500">
              Retos activos
            </p>
            <p className="mt-2 text-4xl font-black text-white">
              {activeChallenges.length}
            </p>
          </article>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">Participantes</h2>
              <span className="text-xs uppercase tracking-[0.2em] text-slate-500">
                Tiempo real
              </span>
            </div>

            {status === 'FINISHED' ? (
              <p className="mt-3 rounded-2xl border border-emerald-300/20 bg-emerald-400/5 p-3 text-xs text-emerald-100">
                El juego terminó. Quita o incluye participantes con los botones
                de cada fila, agrega retos nuevos y pulsa "Comenzar nuevo juego"
                para preparar la revancha con el mismo código.
              </p>
            ) : null}

            <ul className="mt-4 space-y-3">
              {participants.length === 0 ? (
                <li className="rounded-2xl border border-dashed border-white/10 p-6 text-sm text-slate-500">
                  Comparte el código{' '}
                  <span className="font-mono text-amber-200">
                    {organizer.code}
                  </span>{' '}
                  para que se inscriban.
                </li>
              ) : (
                participants.map((participant) => {
                  const badge = participantBadge(participant);
                  return (
                    <li
                      key={participant.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            participant.connectionStatus === 'connected'
                              ? 'bg-emerald-400'
                              : 'bg-slate-600'
                          }`}
                        />
                        <span className="font-semibold text-white">
                          {participant.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {status === 'WAITING' ||
                        status === 'READY' ||
                        status === 'FINISHED' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleParticipant(participant)}
                            title={
                              participant.isActive
                                ? 'Quitar del próximo juego'
                                : 'Incluir en el próximo juego'
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-semibold transition disabled:opacity-40 ${
                              participant.isActive
                                ? 'border-rose-300/30 text-rose-200 hover:bg-rose-400/10'
                                : 'border-emerald-300/30 text-emerald-200 hover:bg-emerald-400/10'
                            }`}
                          >
                            {participant.isActive ? 'Quitar' : 'Incluir'}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </section>

          <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-white">Retos</h2>
              <button
                type="button"
                onClick={() => void handleImportStoredChallenges()}
                disabled={busy}
                className="rounded-xl border border-amber-300/30 bg-amber-400/10 px-4 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Cargar retos almacenados
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Estos retos aparecerán en la ruleta de esta sesión. Puedes cargar
              el catálogo listo incluido en la app y luego desactivar o agregar
              los que quieras.
            </p>

            <form onSubmit={handleAddChallenge} className="mt-4 space-y-3">
              <input
                value={challengeTitle}
                onChange={(event) => setChallengeTitle(event.target.value)}
                placeholder="Ej. Imitar a un animal"
                className="w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-white outline-none ring-amber-300/50 focus:ring-2"
              />
              <div className="flex gap-2">
                <input
                  value={challengeCategory}
                  onChange={(event) => setChallengeCategory(event.target.value)}
                  placeholder="Categoría (opcional)"
                  className="w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-white outline-none ring-amber-300/50 focus:ring-2"
                />
                <button
                  type="submit"
                  disabled={busy || !challengeTitle.trim()}
                  className="rounded-2xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Agregar
                </button>
              </div>
            </form>

            <ul className="mt-4 space-y-2">
              {(snapshot?.challenges ?? []).length === 0 ? (
                <li className="rounded-2xl border border-dashed border-white/10 p-6 text-sm text-slate-500">
                  Todavía no hay retos. Se requiere al menos uno para iniciar.
                </li>
              ) : (
                snapshot?.challenges.map((challenge) => (
                  <li
                    key={challenge.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-3"
                  >
                    <div>
                      <p className="font-semibold text-white">{challenge.title}</p>
                      {challenge.category ? (
                        <p className="text-xs uppercase tracking-wide text-slate-500">
                          {challenge.category}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleChallenge(challenge)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        challenge.isActive
                          ? 'border-emerald-300/30 bg-emerald-400/10 text-emerald-200'
                          : 'border-slate-400/30 bg-slate-400/10 text-slate-300'
                      }`}
                    >
                      {challenge.isActive ? 'Activo' : 'Inactivo'}
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>

        <section className="mt-8 rounded-3xl border border-white/10 bg-white/5 p-6">
          <h2 className="text-xl font-bold text-white">Controles del juego</h2>
          <p className="mt-1 text-sm text-slate-400">
            Inicia la partida cuando haya dos participantes y al menos un reto
            activo.
          </p>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleStartGame()}
              disabled={actionBusy || status !== 'READY'}
              className="rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Iniciar juego
            </button>
            <button
              type="button"
              onClick={() => void handlePauseGame()}
              disabled={actionBusy || status !== 'PLAYING'}
              className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Pausar
            </button>
            <button
              type="button"
              onClick={() => void handleResumeGame()}
              disabled={actionBusy || status !== 'PAUSED'}
              className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Reanudar
            </button>
            <button
              type="button"
              onClick={() => void handleFinishGame()}
              disabled={actionBusy || status === 'FINISHED'}
              className="rounded-xl border border-rose-300/30 px-5 py-3 text-sm font-semibold text-rose-200 transition hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Finalizar
            </button>
            {status === 'FINISHED' ? (
              <button
                type="button"
                onClick={() => void handleRematch()}
                disabled={actionBusy}
                className="rounded-xl bg-emerald-400 px-5 py-3 text-sm font-black text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Comenzar nuevo juego
              </button>
            ) : null}
          </div>

          {snapshot ? (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                  Rondas
                </p>
                <p className="mt-1 text-sm text-slate-300">
                  Ronda actual{' '}
                  <strong className="text-white">
                    {snapshot.session.currentRound}
                  </strong>{' '}
                  de{' '}
                  <strong className="text-white">
                    {snapshot.session.totalRounds}
                  </strong>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Una ronda se cumple cuando todos los participantes han tenido su
                  turno.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleChangeRounds(-1)}
                  disabled={
                    busy ||
                    status === 'FINISHED' ||
                    snapshot.session.totalRounds <=
                      snapshot.session.currentRound
                  }
                  className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Quitar ronda
                </button>
                <button
                  type="button"
                  onClick={() => void handleChangeRounds(1)}
                  disabled={
                    busy ||
                    status === 'FINISHED' ||
                    snapshot.session.totalRounds >= 20
                  }
                  className="rounded-xl border border-amber-300/30 px-4 py-2 text-sm font-semibold text-amber-200 transition hover:bg-amber-400/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  + Agregar ronda
                </button>
              </div>
            </div>
          ) : null}

          {snapshot?.session.status === 'PLAYING' ? (
            <div className="mt-6 rounded-2xl border border-white/10 bg-slate-950/40 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                Ronda {snapshot.session.currentRound} de{' '}
                {snapshot.session.totalRounds}
              </p>
              <p className="mt-2 text-sm text-slate-300">
                Turno de{' '}
                <strong className="text-white">
                  {turnHolder?.name ?? 'sin titular'}
                </strong>
              </p>
              {snapshot.selectedParticipantId ? (
                <p className="mt-1 text-sm text-slate-300">
                  Seleccionado:{' '}
                  <strong className="text-amber-200">
                    {selectedParticipant?.name ?? '—'}
                  </strong>
                </p>
              ) : null}

              {snapshot.voting ? (
                <div className="mt-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">
                    Votación en curso
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-200">
                    {snapshot.voting.participantName}
                  </p>
                  <p className="text-sm text-slate-300">
                    {snapshot.voting.challengeTitle}
                  </p>

                  <ul className="mt-3 space-y-2">
                    {snapshot.voting.voters.map((voter) => (
                      <li
                        key={voter.participantId}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/50 px-3 py-2 text-sm"
                      >
                        <span className="flex items-center gap-2 text-slate-200">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              voter.hasVoted ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          {voter.name}
                          {!voter.isActive ? (
                            <span className="text-xs text-slate-500">
                              (inactivo)
                            </span>
                          ) : voter.connectionStatus !== 'connected' ? (
                            <span className="text-xs text-slate-500">
                              (sin conexión)
                            </span>
                          ) : null}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            voter.hasVoted ? 'text-emerald-200' : 'text-slate-400'
                          }`}
                        >
                          {voter.hasVoted ? 'Votó' : 'Pendiente'}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <p className="mt-3 text-sm font-semibold text-white">
                    {snapshot.voting.votesReceived} de{' '}
                    {snapshot.voting.votesRequired} votos
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        actionBusy ||
                        snapshot.voting.votesReceived <
                          snapshot.voting.votesRequired
                      }
                      onClick={() => void handleCloseVoting()}
                      className="rounded-xl bg-emerald-400 px-4 py-2 text-sm font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Cerrar votación
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleAnnulParticipation()}
                      className="rounded-xl border border-rose-300/30 px-4 py-2 text-sm font-semibold text-rose-200 disabled:opacity-40"
                    >
                      Anular participación
                    </button>
                  </div>
                </div>
              ) : snapshot.activeChallenge &&
                snapshot.session.phase === 'CHALLENGE_ACTIVE' ? (
                <div className="mt-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">
                    Reto asignado
                  </p>
                  <p className="mt-1 text-xl font-bold text-amber-200">
                    {snapshot.activeChallenge.title}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleResolveChallenge('COMPLETED')}
                      className="rounded-xl bg-emerald-400 px-4 py-2 text-sm font-black text-slate-950 disabled:opacity-40"
                    >
                      Cumplido
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleResolveChallenge('SKIPPED')}
                      className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      Saltar
                    </button>
                    <button
                      type="button"
                      disabled={
                        actionBusy ||
                        snapshot.challenges.filter(
                          (challenge) =>
                            challenge.isActive &&
                            challenge.id !== snapshot.activeChallenge?.challengeId,
                        ).length === 0
                      }
                      onClick={() => void handleResolveChallenge('REASSIGN')}
                      className="rounded-xl border border-amber-300/30 px-4 py-2 text-sm font-semibold text-amber-200 disabled:opacity-30"
                    >
                      Reasignar
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  Esperando el giro de la ruleta.
                </p>
              )}
            </div>
          ) : null}
        </section>

        <section className="mt-8 grid gap-4 lg:grid-cols-3">
          <article className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <h2 className="text-lg font-bold text-white">Ranking de la ronda</h2>
            <p className="mt-1 text-xs text-slate-500">
              Ronda {snapshot?.session.currentRound ?? 1} · solo participaciones
              puntuables
            </p>
            <ul className="mt-4 space-y-2">
              {(snapshot?.rankings.round ?? []).length === 0 ? (
                <li className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-slate-500">
                  Aún no hay puntajes en esta ronda.
                </li>
              ) : (
                snapshot?.rankings.round.map((entry) => (
                  <li
                    key={entry.participantId}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-2 text-sm"
                  >
                    <span className="font-semibold text-white">
                      #{entry.position} {entry.name}
                    </span>
                    <span className="text-amber-200">
                      {entry.totalPoints} pts · prom. {entry.average}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </article>

          <article className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <h2 className="text-lg font-bold text-white">Ranking general</h2>
            <p className="mt-1 text-xs text-slate-500">
              Puntos acumulados entre rondas
            </p>
            <ul className="mt-4 space-y-2">
              {(snapshot?.rankings.overall ?? []).length === 0 ? (
                <li className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-slate-500">
                  Aún no hay puntajes acumulados.
                </li>
              ) : (
                snapshot?.rankings.overall.map((entry) => (
                  <li
                    key={entry.participantId}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-2 text-sm"
                  >
                    <span className="font-semibold text-white">
                      #{entry.position} {entry.name}
                    </span>
                    <span className="text-amber-200">
                      {entry.totalPoints} pts · prom. {entry.average}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </article>

          <article className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <h2 className="text-lg font-bold text-white">Sin puntaje</h2>
            <p className="mt-1 text-xs text-slate-500">
              Retos saltados, turnos omitidos y anulaciones
            </p>
            <ul className="mt-4 space-y-2">
              {(snapshot?.rankings.unscored ?? []).length === 0 ? (
                <li className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-slate-500">
                  Todos tienen puntaje registrado.
                </li>
              ) : (
                snapshot?.rankings.unscored.map((entry) => (
                  <li
                    key={entry.participantId}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-2 text-sm"
                  >
                    <span className="text-slate-200">{entry.name}</span>
                    <span className="text-xs text-slate-500">
                      {entry.skipped} saltados · {entry.annulled} anulados
                    </span>
                  </li>
                ))
              )}
            </ul>
          </article>
        </section>
      </div>
    </main>
  );
}

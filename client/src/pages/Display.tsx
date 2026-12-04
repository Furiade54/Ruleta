import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import type { Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type ChallengeAssignedPayload,
  type SessionSnapshot,
  type WheelResultPayload,
} from '@ruleta/shared';
import { SpinWheel, type WheelSpin } from '../components/wheels/SpinWheel';
import { DraggableBlock } from '../components/display/DraggableBlock';
import { enableAudio } from '../lib/audio';
import { getSessionSnapshot } from '../services/api';
import { connectToSession } from '../services/socket';
import wallpaper from '../assets/wallpaper-tv-1920x1080.webp';

function statusMessage(snapshot: SessionSnapshot | null): string {
  if (!snapshot) {
    return 'Conectando con la sesión…';
  }
  switch (snapshot.session.status) {
    case 'WAITING':
      return 'Esperando participantes…';
    case 'READY':
      return 'Todo listo. El organizador iniciará el juego.';
    case 'PLAYING':
      return snapshot.session.phase === 'VOTING'
        ? 'Votación en curso. Califica desde tu celular.'
        : 'Juego en curso.';
    case 'PAUSED':
      return 'Juego pausado.';
    case 'FINISHED':
      return 'Juego finalizado. ¡Gracias por participar!';
    default:
      return '';
  }
}

function FinalResults({ snapshot }: { snapshot: SessionSnapshot }) {
  const ranking = snapshot.rankings.overall;
  const unscored = snapshot.rankings.unscored;
  const winner = ranking[0];
  const rest = ranking.slice(3);
  const podium = [
    {
      entry: ranking[1],
      height: 'h-44',
      tone: 'border-slate-200/40 bg-slate-200/10 text-slate-100',
    },
    {
      entry: ranking[0],
      height: 'h-60',
      tone: 'border-amber-300/60 bg-amber-400/15 text-amber-100',
    },
    {
      entry: ranking[2],
      height: 'h-36',
      tone: 'border-orange-400/40 bg-orange-400/10 text-orange-100',
    },
  ];

  return (
    <main
      className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-slate-950 bg-cover bg-center px-10 py-8"
      style={{
        backgroundImage: `linear-gradient(rgba(2, 6, 23, 0.45), rgba(2, 6, 23, 0.82)), url(${wallpaper})`,
      }}
    >
      <header className="text-center text-white">
        <p className="text-xs font-semibold uppercase tracking-[0.4em] text-amber-300">
          Ruleta Familiar · {snapshot.session.code}
        </p>
        <h1 className="mt-2 text-[clamp(2.5rem,5vw,4.5rem)] font-black leading-none drop-shadow-lg">
          Juego finalizado
        </h1>
        {winner ? (
          <p className="mt-4 text-[clamp(1.25rem,2.4vw,2.25rem)] font-bold text-white/90">
            Ganador:{' '}
            <span className="text-amber-300">{winner.name}</span> con{' '}
            {winner.totalPoints} puntos
          </p>
        ) : (
          <p className="mt-4 text-xl font-semibold text-white/70">
            No hubo participaciones puntuables.
          </p>
        )}
      </header>

      <section className="flex flex-1 flex-col items-center justify-center py-6">
        {ranking.length > 0 ? (
          <>
            <div className="flex items-end justify-center gap-5">
              {podium.map(({ entry, height, tone }) =>
                entry ? (
                  <motion.div
                    key={entry.participantId}
                    initial={{ opacity: 0, y: 40 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: 'spring', stiffness: 140, damping: 18 }}
                    className="flex w-[clamp(9rem,16vw,15rem)] flex-col items-center"
                  >
                    <p className="text-[clamp(1.25rem,2.4vw,2.25rem)] font-black text-white drop-shadow">
                      {entry.name}
                    </p>
                    <p className="text-lg font-bold text-amber-200">
                      {entry.totalPoints} pts
                    </p>
                    <p className="text-xs uppercase tracking-[0.2em] text-white/60">
                      prom. {entry.average}
                    </p>
                    <div
                      className={`mt-3 flex w-full ${height} flex-col items-center justify-start rounded-t-2xl border ${tone} backdrop-blur`}
                    >
                      <p className="mt-3 text-5xl font-black">
                        #{entry.position}
                      </p>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-white/60">
                        {entry.participations} participación
                        {entry.participations === 1 ? '' : 'es'}
                      </p>
                    </div>
                  </motion.div>
                ) : null,
              )}
            </div>

            {rest.length > 0 ? (
              <div className="mt-8 w-full max-w-4xl">
                <p className="text-center text-xs font-semibold uppercase tracking-[0.35em] text-white/50">
                  Clasificación completa
                </p>
                <ol className="mt-3 grid gap-2 sm:grid-cols-2">
                  {rest.map((entry) => (
                    <li
                      key={entry.participantId}
                      className="flex items-center justify-between rounded-2xl border border-white/15 bg-slate-950/60 px-5 py-3 text-white backdrop-blur"
                    >
                      <span className="text-lg font-bold">
                        #{entry.position} {entry.name}
                      </span>
                      <span className="text-lg font-black text-amber-200">
                        {entry.totalPoints} pts
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      <footer className="space-y-3">
        {unscored.length > 0 ? (
          <div className="rounded-3xl border border-white/10 bg-slate-950/60 p-4 backdrop-blur">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-white/50">
              Sin puntaje
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {unscored.map((entry) => (
                <li
                  key={entry.participantId}
                  className="rounded-full border border-white/15 px-4 py-1 text-sm text-white/70"
                >
                  {entry.name} · {entry.skipped} saltados · {entry.annulled}{' '}
                  anulados
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-center text-sm uppercase tracking-[0.4em] text-white/40">
          Gracias por participar
        </p>
      </footer>
    </main>
  );
}

export default function Display() {
  const { code } = useParams<{ code?: string }>();
  const sessionCode = code?.toUpperCase();
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [participantSpin, setParticipantSpin] = useState<WheelSpin | null>(null);
  const [challengeSpin, setChallengeSpin] = useState<WheelSpin | null>(null);
  const [closedScore, setClosedScore] = useState<{
    participantId: string;
    score: number;
  } | null>(null);
  const [layoutResetToken, setLayoutResetToken] = useState(0);
  const screenRef = useRef<HTMLElement | null>(null);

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
    if (!sessionCode) {
      return;
    }

    let active = true;
    let socket: Socket | null = null;
    const onUpdate = () => {
      void refresh();
    };
    const onWheelResult = (payload: WheelResultPayload) => {
      setParticipantSpin({
        winnerId: payload.selectedParticipantId,
        token: Date.now(),
        startedAt: payload.startedAt,
        durationMs: payload.animationDuration,
      });
    };
    const onChallengeAssigned = (payload: ChallengeAssignedPayload) => {
      setChallengeSpin({
        winnerId: payload.challengeId,
        token: Date.now(),
        startedAt: payload.startedAt,
        durationMs: payload.animationDuration,
      });
    };
    const onVotingStarted = () => {
      setClosedScore(null);
    };
    const onVotingClosed = (payload: {
      participantId: string;
      score: number;
    }) => {
      setClosedScore({
        participantId: payload.participantId,
        score: payload.score,
      });
    };

    setParticipantSpin(null);
    setChallengeSpin(null);

    connectToSession({ code: sessionCode, role: 'display' })
      .then((connection) => {
        if (!active) {
          connection.socket.disconnect();
          return;
        }
        socket = connection.socket;
        setSnapshot(connection.snapshot);
        socket.on(SOCKET_EVENTS.participantRegistered, onUpdate);
        socket.on(SOCKET_EVENTS.participantUpdated, onUpdate);
        socket.on(SOCKET_EVENTS.gameUpdated, onUpdate);
        socket.on(SOCKET_EVENTS.wheelResult, onWheelResult);
        socket.on(SOCKET_EVENTS.challengeAssigned, onChallengeAssigned);
        socket.on(SOCKET_EVENTS.challengeReassigned, onChallengeAssigned);
        socket.on(SOCKET_EVENTS.votingStarted, onVotingStarted);
        socket.on(SOCKET_EVENTS.votingClosed, onVotingClosed);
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
      socket?.disconnect();
    };
  }, [sessionCode, refresh]);

  const participantItems = useMemo(() => {
    const eligibleIds = new Set(snapshot?.eligibleParticipantIds ?? []);
    return (snapshot?.participants ?? [])
      .filter((participant) => eligibleIds.has(participant.id))
      .map((participant) => ({ id: participant.id, label: participant.name }));
  }, [snapshot]);

  const challengeItems = useMemo(
    () =>
      (snapshot?.challenges ?? [])
        .filter((challenge) => challenge.isActive)
        .map((challenge) => ({
          id: challenge.id,
          label: challenge.title,
        })),
    [snapshot],
  );

  function handleToggleSound() {
    if (soundEnabled) {
      setSoundEnabled(false);
      return;
    }
    setSoundEnabled(enableAudio());
  }

  if (!sessionCode) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-950 px-6 text-center">
        <h1 className="text-3xl font-black text-white">Pantalla del televisor</h1>
        <p className="max-w-md text-slate-400">
          Abre esta pantalla desde el panel del organizador para vincularla a una
          sesión.
        </p>
        <Link
          to="/admin"
          className="rounded-2xl bg-amber-400 px-6 py-3 font-black text-slate-950"
        >
          Ir al panel
        </Link>
      </main>
    );
  }

  const joinUrl = `${window.location.origin}/join/${sessionCode}`;
  const participants = snapshot?.participants ?? [];
  const connected = participants.filter(
    (participant) => participant.connectionStatus === 'connected',
  ).length;
  const selectedParticipant = participants.find(
    (participant) => participant.id === snapshot?.selectedParticipantId,
  );
  const turnHolder = participants.find(
    (participant) => participant.id === snapshot?.turnHolderId,
  );
  const voting = snapshot?.voting ?? null;
  const closedParticipant = participants.find(
    (participant) => participant.id === closedScore?.participantId,
  );
  const overallTop = snapshot?.rankings.overall.slice(0, 5) ?? [];
  const roundTop = snapshot?.rankings.round[0];

  if (snapshot?.session.status === 'FINISHED') {
    return <FinalResults snapshot={snapshot} />;
  }

  return (
    <main
      ref={screenRef}
      className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-slate-950 bg-cover bg-center px-10 py-6"
      style={{
        backgroundImage: `linear-gradient(rgba(2, 6, 23, 0.35), rgba(2, 6, 23, 0.72)), url(${wallpaper})`,
      }}
    >
      <header className="flex items-start justify-between gap-6 text-white">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.4em] text-amber-300">
            Ruleta Familiar · {sessionCode}
          </p>
          <h1 className="mt-1 text-4xl font-black drop-shadow-lg">
            {snapshot?.session.name ?? '¡Bienvenidos!'}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleToggleSound}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold backdrop-blur transition ${
              soundEnabled
                ? 'border-emerald-300/40 bg-emerald-400/15 text-emerald-100'
                : 'border-white/20 bg-slate-950/50 text-white/80 hover:bg-slate-900/70'
            }`}
          >
            {soundEnabled ? 'Silenciar' : 'Activar sonido'}
          </button>

          <button
            type="button"
            onClick={() => setLayoutResetToken((value) => value + 1)}
            className="rounded-xl border border-white/20 bg-slate-950/50 px-4 py-2 text-sm font-semibold text-white/80 backdrop-blur transition hover:bg-slate-900/70"
          >
            Restablecer vista
          </button>

          <div className="rounded-2xl border border-white/20 bg-slate-950/60 px-5 py-3 text-right backdrop-blur">
            <p className="text-xs uppercase tracking-[0.2em] text-white/60">
              Estado
            </p>
            <p className="text-lg font-bold">
              {snapshot?.session.status ?? 'CONECTANDO'}
            </p>
            <p className="text-xs text-white/60">
              {participants.length} inscritos · {connected} conectados
            </p>
            {snapshot &&
            (snapshot.session.status === 'PLAYING' ||
              snapshot.session.status === 'PAUSED') ? (
              <p className="text-xs font-semibold text-amber-200">
                Ronda {snapshot.session.currentRound} de{' '}
                {snapshot.session.totalRounds}
              </p>
            ) : null}
          </div>
        </div>
      </header>

      <section className="relative flex flex-1 items-center justify-center gap-10 py-5">
        <DraggableBlock
          storageKey="participants"
          constraintsRef={screenRef}
          resetToken={layoutResetToken}
          className="flex flex-col items-center gap-3"
        >
          <SpinWheel
            items={participantItems}
            spin={participantSpin}
            restingWinnerId={snapshot?.selectedParticipantId ?? null}
            soundEnabled={soundEnabled}
            emptyLabel="Sin participantes elegibles"
            className="w-[min(46vh,430px)]"
          />
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-white/60">
            Ruleta de participantes
          </p>
        </DraggableBlock>

        <div className="flex w-[290px] flex-col items-center gap-3">
          <DraggableBlock
            storageKey="challenges"
            constraintsRef={screenRef}
            resetToken={layoutResetToken}
            className="flex flex-col items-center gap-3"
          >
            <SpinWheel
              items={challengeItems}
              spin={challengeSpin}
              restingWinnerId={snapshot?.activeChallenge?.challengeId ?? null}
              soundEnabled={soundEnabled}
              emptyLabel="Sin retos activos"
              className="w-[min(26vh,250px)]"
            />
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-white/60">
              Ruleta de retos
            </p>
          </DraggableBlock>

          <DraggableBlock
            storageKey="qr"
            constraintsRef={screenRef}
            resetToken={layoutResetToken}
            className="w-full"
          >
            <div className="w-full rounded-3xl border border-white/15 bg-slate-950/70 p-4 backdrop-blur">
              <p className="text-center text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">
                Únete desde tu celular
              </p>
              <div className="mt-3 flex justify-center rounded-2xl bg-white p-2">
                <QRCodeSVG value={joinUrl} size={126} />
              </div>
              <p className="mt-3 text-center text-sm text-slate-300">
                Código{' '}
                <span className="font-mono text-lg tracking-[0.3em] text-amber-200">
                  {sessionCode}
                </span>
              </p>
            </div>
          </DraggableBlock>

          <div className="w-full rounded-3xl border border-white/15 bg-slate-950/70 p-4 backdrop-blur">
            <p className="text-center text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">
              Ranking general
            </p>
            <ol className="mt-3 space-y-1 text-sm text-white/90">
              {overallTop.length === 0 ? (
                <li className="text-center text-white/50">Sin puntajes aún</li>
              ) : (
                overallTop.map((entry) => (
                  <li
                    key={entry.participantId}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>
                      #{entry.position} {entry.name}
                    </span>
                    <span className="font-bold text-amber-200">
                      {entry.totalPoints}
                    </span>
                  </li>
                ))
              )}
            </ol>
            {roundTop ? (
              <p className="mt-2 text-center text-xs text-white/60">
                Mejor de la ronda: {roundTop.name} ({roundTop.totalPoints})
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <footer className="space-y-3 text-white/80">
        <div className="flex flex-wrap gap-2">
          {participants.length === 0 ? (
            <span className="rounded-full border border-dashed border-white/20 px-4 py-2 text-sm text-white/60">
              Aún no hay participantes inscritos.
            </span>
          ) : (
            participants.map((participant) => (
              <span
                key={participant.id}
                className="flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/50 px-4 py-2 text-sm backdrop-blur"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    participant.connectionStatus === 'connected'
                      ? 'bg-emerald-400'
                      : 'bg-white/30'
                  }`}
                />
                {participant.name}
              </span>
            ))
          )}
        </div>

        {voting ? (
          <motion.div
            key={`voting-${voting.assignmentId}`}
            initial={{ opacity: 0, y: 28, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 200, damping: 20 }}
            className="rounded-3xl border border-sky-300/40 bg-slate-950/80 px-10 py-5 text-center shadow-[0_0_80px_rgba(56,189,248,0.22)] backdrop-blur"
          >
            <p className="text-sm font-semibold uppercase tracking-[0.45em] text-sky-300">
              Votación en curso
            </p>
            <p className="mt-1 text-[clamp(2.25rem,5vw,4.5rem)] font-black leading-none text-white drop-shadow-lg">
              {voting.participantName}
            </p>
            <p className="mt-2 text-[clamp(1.25rem,2.4vw,2.5rem)] font-bold leading-tight text-amber-200 drop-shadow">
              {voting.challengeTitle}
            </p>
            <p className="mt-3 text-xl font-semibold text-white/80">
              {voting.votesReceived} de {voting.votesRequired} votos
            </p>
          </motion.div>
        ) : selectedParticipant ? (
          <motion.div
            key={selectedParticipant.id}
            initial={{ opacity: 0, y: 28, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 200, damping: 20 }}
            className="rounded-3xl border border-amber-300/40 bg-slate-950/80 px-10 py-5 text-center shadow-[0_0_80px_rgba(251,191,36,0.22)] backdrop-blur"
          >
            <p className="text-sm font-semibold uppercase tracking-[0.45em] text-amber-300">
              Le tocó a
            </p>
            <p className="mt-1 text-[clamp(2.75rem,6vw,5.5rem)] font-black leading-none text-white drop-shadow-lg">
              {selectedParticipant.name}
            </p>
            {snapshot?.activeChallenge ? (
              <p className="mt-3 text-[clamp(1.5rem,3vw,3rem)] font-black leading-tight text-amber-200 drop-shadow">
                {snapshot.activeChallenge.title}
              </p>
            ) : (
              <p className="mt-3 text-xl font-semibold text-white/70">
                Girando el reto…
              </p>
            )}
          </motion.div>
        ) : turnHolder && snapshot?.session.status === 'PLAYING' ? (
          <p className="text-xl font-bold text-white drop-shadow">
            Turno de: {turnHolder.name}
          </p>
        ) : null}

        {closedScore && closedParticipant ? (
          <p className="text-xl font-bold text-emerald-200 drop-shadow">
            Puntaje de {closedParticipant.name}: {closedScore.score} puntos
          </p>
        ) : null}

        {!selectedParticipant && snapshot?.activeChallenge ? (
          <p className="text-2xl font-black text-white drop-shadow">
            Reto: {snapshot.activeChallenge.title}
          </p>
        ) : null}

        <div className="flex items-end justify-between">
          <p className="text-lg font-semibold">{statusMessage(snapshot)}</p>
          <p className="text-right text-sm uppercase tracking-[0.3em] text-white/50">
            Arrastra los elementos · Pantalla principal
          </p>
        </div>
        {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      </footer>
    </main>
  );
}

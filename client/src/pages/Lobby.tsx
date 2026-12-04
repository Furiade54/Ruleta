import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { SessionSnapshot } from '@ruleta/shared';
import { getSessionSnapshot } from '../services/api';
import { loadParticipant } from '../services/storage';

export default function Lobby() {
  const { code } = useParams<{ code: string }>();
  const sessionCode = code?.toUpperCase();
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stored = sessionCode ? loadParticipant(sessionCode) : null;

  useEffect(() => {
    if (!sessionCode) {
      return;
    }
    getSessionSnapshot(sessionCode)
      .then(setSnapshot)
      .catch((caught) =>
        setError(
          caught instanceof Error ? caught.message : 'No se pudo cargar la sesión.',
        ),
      );
  }, [sessionCode]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 py-12">
      <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-white/5 p-8 text-center shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">
          Sala de espera
        </p>
        <h1 className="mt-3 text-3xl font-black text-white">
          {snapshot?.session.name ?? `Sesión ${sessionCode}`}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Código{' '}
          <span className="font-mono tracking-[0.3em] text-amber-200">
            {sessionCode}
          </span>
        </p>

        <div className="mt-6 flex justify-center gap-3 text-sm text-slate-400">
          <span className="rounded-full border border-white/10 px-4 py-1">
            {snapshot?.participants.length ?? 0} inscritos
          </span>
          <span className="rounded-full border border-white/10 px-4 py-1">
            {(snapshot?.challenges ?? []).filter((item) => item.isActive).length}{' '}
            retos activos
          </span>
        </div>

        <div className="mt-8 rounded-2xl border border-dashed border-white/15 p-6">
          {snapshot?.participants.length ? (
            <ul className="space-y-2 text-left">
              {snapshot.participants.map((participant) => (
                <li
                  key={participant.id}
                  className="flex items-center justify-between rounded-xl bg-slate-900/60 px-3 py-2 text-sm text-slate-200"
                >
                  <span>{participant.name}</span>
                  <span className="text-xs text-slate-500">
                    {participant.connectionStatus === 'connected'
                      ? 'Conectado'
                      : 'Desconectado'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-slate-500">
              Todavía no hay participantes conectados.
            </p>
          )}
        </div>

        <div className="mt-8 flex flex-col gap-3">
          {stored ? (
            <Link
              to={`/participant/${sessionCode}`}
              className="rounded-2xl bg-amber-400 px-5 py-3 font-black text-slate-950"
            >
              Ir a mi pantalla
            </Link>
          ) : (
            <Link
              to={`/join/${sessionCode}`}
              className="rounded-2xl bg-amber-400 px-5 py-3 font-black text-slate-950"
            >
              Inscribirme
            </Link>
          )}
          <Link to="/" className="text-sm text-amber-300 hover:text-amber-200">
            Volver al inicio
          </Link>
        </div>

        {error ? (
          <p className="mt-4 text-sm text-rose-300">{error}</p>
        ) : null}
      </section>
    </main>
  );
}

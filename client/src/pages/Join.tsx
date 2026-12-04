import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { registerParticipant } from '../services/api';
import { loadParticipant, saveParticipant } from '../services/storage';

export default function Join() {
  const params = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const [code, setCode] = useState(params.code?.toUpperCase() ?? '');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const normalizedCode = code.trim().toUpperCase();
  const existing = normalizedCode ? loadParticipant(normalizedCode) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!normalizedCode) {
      setError('Ingresa el código de la sesión.');
      return;
    }
    if (!name.trim()) {
      setError('Ingresa tu nombre.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await registerParticipant(normalizedCode, name.trim());
      saveParticipant(normalizedCode, {
        participantId: result.participant.id,
        name: result.participant.name,
        token: result.accessToken,
      });
      navigate(`/participant/${normalizedCode}`);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'No se pudo completar la inscripción.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 py-12">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl backdrop-blur"
      >
        <Link to="/" className="text-sm text-amber-300 hover:text-amber-200">
          ← Volver
        </Link>
        <h1 className="mt-6 text-3xl font-black text-white">Unirme a la sesión</h1>
        <p className="mt-2 text-sm text-slate-400">
          Escribe tu nombre. No necesitas crear una cuenta.
        </p>

        {existing ? (
          <div className="mt-6 rounded-2xl border border-emerald-300/30 bg-emerald-400/10 p-4 text-sm text-emerald-100">
            Ya estás inscrito como <strong>{existing.name}</strong>.
            <Link
              to={`/participant/${normalizedCode}`}
              className="mt-3 block font-bold text-emerald-200 underline"
            >
              Ir a mi pantalla de participante
            </Link>
          </div>
        ) : (
          <>
            {params.code ? null : (
              <label className="mt-6 block text-sm font-semibold text-slate-200">
                Código de sesión
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  placeholder="Ej. ABC123"
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 font-mono text-lg tracking-[0.25em] text-white outline-none ring-amber-300/50 focus:ring-2"
                />
              </label>
            )}

            <label className="mt-5 block text-sm font-semibold text-slate-200">
              Tu nombre
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. María"
                className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-base text-white outline-none ring-amber-300/50 transition focus:ring-2"
              />
            </label>

            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="mt-6 w-full rounded-2xl bg-amber-400 px-5 py-4 text-lg font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? 'Inscribiendo…' : 'Confirmar inscripción'}
            </button>
          </>
        )}

        {error ? (
          <p className="mt-5 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
            {error}
          </p>
        ) : null}
      </form>
    </main>
  );
}

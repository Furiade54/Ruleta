import { Link } from 'react-router-dom';

const options = [
  {
    to: '/join',
    title: 'Soy invitado',
    description: 'Únete a la sesión con el enlace o código que compartió el organizador.',
    accent: 'from-amber-400/20 to-amber-300/5 border-amber-300/30',
  },
  {
    to: '/admin',
    title: 'Soy organizador',
    description: 'Crea la sesión, digita los retos y controla el desarrollo del juego.',
    accent: 'from-rose-400/20 to-rose-300/5 border-rose-300/30',
  },
  {
    to: '/display',
    title: 'Pantalla del televisor',
    description: 'Abre esta vista en el televisor o proyector de la celebración.',
    accent: 'from-sky-400/20 to-sky-300/5 border-sky-300/30',
  },
];

export default function Home() {
  return (
    <main
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-16"
      style={{
        background:
          'radial-gradient(circle at 20% 0%, rgba(251,191,36,0.22), transparent 45%), radial-gradient(circle at 80% 100%, rgba(244,63,94,0.18), transparent 45%), #020617',
      }}
    >
      <div className="relative w-full max-w-5xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.4em] text-amber-300">
          Cumpleaños y reuniones familiares
        </p>
        <h1 className="mt-4 text-5xl font-black tracking-tight text-white sm:text-7xl">
          Ruleta Familiar
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-300">
          Una ruleta elige a un invitado, otra le asigna un reto y todos los
          dispositivos ven el mismo momento en tiempo real.
        </p>

        <div className="mt-12 grid gap-4 sm:grid-cols-3">
          {options.map((option) => (
            <Link
              key={option.to}
              to={option.to}
              className={`rounded-3xl border bg-gradient-to-b p-6 text-left transition hover:-translate-y-1 hover:border-white/40 ${option.accent}`}
            >
              <h2 className="text-xl font-bold text-white">{option.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-200/80">
                {option.description}
              </p>
              <span className="mt-6 inline-block text-sm font-semibold text-white">
                Entrar →
              </span>
            </Link>
          ))}
        </div>

        <p className="mt-10 text-xs uppercase tracking-[0.25em] text-slate-500">
          Base del proyecto y motor de reglas en construcción
        </p>
      </div>
    </main>
  );
}

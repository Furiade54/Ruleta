export interface StoredChallenge {
  title: string;
  description: string;
  category: string;
}

/**
 * Catálogo de retos incluido en la aplicación. Se puede editar libremente:
 * el botón "Cargar retos almacenados" inserta los que aún no existan en la
 * sesión (comparando el título sin distinguir mayúsculas).
 */
export const STORED_CHALLENGES: StoredChallenge[] = [
  {
    title: 'Contar un chiste',
    description: 'Cuenta un chiste corto y haz reír al menos a una persona.',
    category: 'Humor',
  },

  {
    title: 'Decir 5 palabras con la letra M',
    description: 'Dilas sin repetir y en menos de 10 segundos.',
    category: 'Palabras',
  },

  {
    title: 'Representar una película sin hablar',
    description: 'Haz mímica para que los demás adivinen la película.',
    category: 'Mímica',
  },
  {
    title: 'Contar una anécdota divertida',
    description: 'Comparte una anécdota breve que te haya pasado o que le haya apsado a otra persona.',
    category: 'Humor',
  },

  {
    title: 'Decir un trabalenguas',
    description: 'Di un trabalenguas sin equivocarte.',
    category: 'Palabras',
  },

  {
    title: 'Contar hasta 10 cambiando la voz',
    description: 'Cuenta del 1 al 10 cambiando de voz en cada número.',
    category: 'Talento',
  },
  {
    title: 'Dar un abrazo a otra persona',
    description: 'Elige a alguien de la reunión y dale un abrazo.',
    category: 'Convivencia',
  },
  {
    title: 'Baila como si tuvieras un pañal gigante',
    description: 'Baila durante 20 segundos como si llevaras un pañal gigante.',
    category: 'Humor',
  },
  {
    title: 'Imita a una gallina poniendo un huevo',
    description: 'Haz la imitación durante 15 segundos.',
    category: 'Mímica',
  },
  {
    title: 'Cuenta una historia con voz de bebé',
    description: 'Inventa y cuenta una historia corta hablando como un bebé.',
    category: 'Humor',
  },
  {
    title: 'Baila reguetón como si tuvieras 80 años',
    description: 'Baila reguetón durante 20 segundos como si tuvieras 80 años.',
    category: 'Humor',
  },
  {
    title: 'Canta una canción infantil como si estuvieras en una ópera',
    description:
      'Canta el estribillo de una canción infantil con voz de ópera.',
    category: 'Talento',
  },
  {
    title: 'Cara chistosa pelando los dientes',
    description:
      'Pela los dientes con una cara chistosa hasta que todos se rían.',
    category: 'Humor',
  },
  {
    title: 'Imita a la cumpleañera cuando quiere algo y no se lo dan',
    description:
      'Haz una imitación exagerada de la cumpleañera cuando quiere algo y no se lo dan.',
    category: 'Humor',
  },
  {
    title: 'Píntale una cara a un globo y dale un discurso romántico',
    description:
      'Dibuja una cara en un globo y dedícale un discurso romántico.',
    category: 'Talento',
  },
  {
    title: 'Imita a un familiar que tú elijas',
    description:
      'Elige a un familiar y haz una imitación corta para que los demás adivinen quién es.',
    category: 'Humor',
  },
  {
    title: 'Dile algo bonito a un familiar cantando',
    description:
      'Elige a un familiar y dile algo bonito cantando; no puedes reírte mientras lo haces.',
    category: 'Talento',
  },
  {
    title: 'Haz una declaración de amor a la pequeña como si fuera una reina',
    description:
      'Haz una declaración de amor exagerada a la pequeña tratándola como una reina.',
    category: 'Humor',
  },
  {
    title: 'Haz la risa más malvada que puedas',
    description:
      'Suelta tu mejor risa malvada; que se sienta desde las entrañas de tu corazón.',
    category: 'Humor',
  },
  {
    title: 'Baila "El chorizo enrollado" como imagines que es',
    description:
      'Inventa el paso de baile "El chorizo enrollado" y muéstralo durante 20 segundos.',
    category: 'Movimiento',
  },
  {
    title: 'Hazte pasar por mexicano o mexicana y declárate con una escoba',
    description:
      'Habla con acento mexicano, toma una escoba o trapera como si fuera un micrófono y haz tu declaración.',
    category: 'Humor',
  },
];

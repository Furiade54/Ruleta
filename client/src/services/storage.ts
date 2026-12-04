export interface OrganizerSession {
  code: string;
  name: string;
  token: string;
}

export interface StoredParticipant {
  participantId: string;
  name: string;
  token: string;
}

const ORGANIZER_KEY = 'ruleta:organizer';
const PARTICIPANT_KEY_PREFIX = 'ruleta:participant:';

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function loadOrganizerSession(): OrganizerSession | null {
  const value = readJson<OrganizerSession>(ORGANIZER_KEY);
  if (!value?.code || !value.token) {
    return null;
  }
  return value;
}

export function saveOrganizerSession(session: OrganizerSession): void {
  window.localStorage.setItem(ORGANIZER_KEY, JSON.stringify(session));
}

export function clearOrganizerSession(): void {
  window.localStorage.removeItem(ORGANIZER_KEY);
}

export function loadParticipant(code: string): StoredParticipant | null {
  const value = readJson<StoredParticipant>(
    `${PARTICIPANT_KEY_PREFIX}${code.toUpperCase()}`,
  );
  if (!value?.participantId || !value.token) {
    return null;
  }
  return value;
}

export function saveParticipant(
  code: string,
  participant: StoredParticipant,
): void {
  window.localStorage.setItem(
    `${PARTICIPANT_KEY_PREFIX}${code.toUpperCase()}`,
    JSON.stringify(participant),
  );
}

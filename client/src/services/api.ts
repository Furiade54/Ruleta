import type {
  ChallengeView,
  SessionSnapshot,
  SessionStatus,
} from '@ruleta/shared';

export const API_URL = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new ApiError(
      'NETWORK_ERROR',
      'No se pudo conectar con el servidor. Verifica que esté en ejecución.',
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | (T & ErrorResponse)
    | null;

  if (!response.ok) {
    throw new ApiError(
      payload?.error?.code ?? 'REQUEST_FAILED',
      payload?.error?.message ?? 'No se pudo completar la solicitud.',
    );
  }

  return payload as T;
}

export interface CreatedSession {
  session: {
    code: string;
    name: string;
    status: SessionStatus;
  };
  organizerToken: string;
}

export interface RegisteredParticipant {
  participant: {
    id: string;
    name: string;
  };
  accessToken: string;
}

export async function createSession(
  name: string,
  totalRounds: number,
): Promise<CreatedSession> {
  return request<CreatedSession>('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, totalRounds }),
  });
}

export async function updateSessionRounds(
  code: string,
  organizerToken: string,
  totalRounds: number,
): Promise<SessionSnapshot> {
  const data = await request<{ snapshot: SessionSnapshot }>(
    `/api/sessions/${encodeURIComponent(code)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${organizerToken}`,
      },
      body: JSON.stringify({ totalRounds }),
    },
  );
  return data.snapshot;
}

export async function getSessionSnapshot(
  code: string,
): Promise<SessionSnapshot> {
  const data = await request<{ snapshot: SessionSnapshot }>(
    `/api/sessions/${encodeURIComponent(code)}`,
  );
  return data.snapshot;
}

export async function registerParticipant(
  code: string,
  name: string,
): Promise<RegisteredParticipant> {
  return request<RegisteredParticipant>(
    `/api/sessions/${encodeURIComponent(code)}/participants`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    },
  );
}

export async function createChallenge(
  code: string,
  organizerToken: string,
  input: { title: string; description?: string; category?: string },
): Promise<ChallengeView> {
  const data = await request<{ challenge: ChallengeView }>(
    `/api/sessions/${encodeURIComponent(code)}/challenges`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${organizerToken}`,
      },
      body: JSON.stringify(input),
    },
  );
  return data.challenge;
}

export async function setChallengeActive(
  code: string,
  organizerToken: string,
  challengeId: string,
  isActive: boolean,
): Promise<ChallengeView> {
  const data = await request<{ challenge: ChallengeView }>(
    `/api/sessions/${encodeURIComponent(code)}/challenges/${encodeURIComponent(challengeId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${organizerToken}`,
      },
      body: JSON.stringify({ isActive }),
    },
  );
  return data.challenge;
}

export async function importStoredChallenges(
  code: string,
  organizerToken: string,
): Promise<{ created: number; snapshot: SessionSnapshot }> {
  return request<{ created: number; snapshot: SessionSnapshot }>(
    `/api/sessions/${encodeURIComponent(code)}/challenges/stored`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${organizerToken}`,
      },
    },
  );
}

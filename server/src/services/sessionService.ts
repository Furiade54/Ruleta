import type { SessionSnapshot } from '@ruleta/shared';
import { STORED_CHALLENGES } from '../data/storedChallenges';
import { prisma } from '../lib/prisma';
import { generateSecret, generateSessionCode, hashToken } from '../lib/tokens';
import { HttpError } from '../http/errors';
import { buildSnapshotByCode, buildSnapshotById } from './gameSnapshot';
import {
  emitGameUpdated,
  emitParticipantRegistered,
  emitParticipantUpdated,
  emitSnapshot,
} from '../realtime/hub';

const REGISTRATION_OPEN_STATUSES = new Set(['WAITING', 'READY']);
const PARTICIPATION_EDITABLE_STATUSES = new Set(['WAITING', 'READY', 'FINISHED']);

function normalizeName(value: string, maxLength: number, label: string): string {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    throw new HttpError(400, 'INVALID_NAME', `${label} es obligatorio.`);
  }
  if (normalized.length > maxLength) {
    throw new HttpError(
      400,
      'INVALID_NAME',
      `${label} no puede superar ${maxLength} caracteres.`,
    );
  }
  return normalized;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export async function createSession(input: {
  name?: string;
  totalRounds?: number;
}) {
  const name = normalizeName(input.name ?? 'Ruleta Familiar', 80, 'El nombre de la sesión');

  let code = generateSessionCode();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const existing = await prisma.session.findUnique({ where: { code } });
    if (!existing) {
      break;
    }
    code = generateSessionCode();
  }

  const organizerToken = generateSecret();
  const session = await prisma.session.create({
    data: {
      code,
      name,
      totalRounds: input.totalRounds ?? 1,
      organizerTokenHash: hashToken(organizerToken),
    },
  });

  return { session, organizerToken };
}

export async function updateSessionRounds(
  code: string,
  token: string,
  totalRounds: number,
) {
  const session = await authenticateOrganizer(code, token);

  if (session.status === 'FINISHED') {
    throw new HttpError(
      409,
      'SESSION_FINISHED',
      'La sesión ya está finalizada.',
    );
  }

  if (totalRounds < session.currentRound) {
    throw new HttpError(
      400,
      'INVALID_ROUNDS',
      `No puedes configurar menos rondas que la ronda actual (${session.currentRound}).`,
    );
  }

  await prisma.session.update({
    where: { id: session.id },
    data: { totalRounds },
  });

  const snapshot = await buildSnapshotByCode(session.code);
  emitSnapshot(session.id, snapshot);

  return snapshot;
}

export async function getSessionByCode(code: string) {
  const session = await prisma.session.findUnique({
    where: { code: normalizeCode(code) },
  });

  if (!session) {
    throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
  }

  return session;
}

export async function registerParticipant(code: string, name: string) {
  const session = await getSessionByCode(code);

  if (!REGISTRATION_OPEN_STATUSES.has(session.status)) {
    throw new HttpError(
      409,
      'REGISTRATION_CLOSED',
      'La inscripción de esta sesión está cerrada.',
    );
  }

  const accessToken = generateSecret();
  const participant = await prisma.participant.create({
    data: {
      sessionId: session.id,
      name: normalizeName(name, 40, 'El nombre'),
      accessTokenHash: hashToken(accessToken),
    },
  });

  emitParticipantRegistered(session.id, {
    id: participant.id,
    name: participant.name,
    isActive: participant.isActive,
    connectionStatus: 'disconnected',
  });

  await refreshReadiness(session.id);

  return { participant, accessToken };
}

export async function authenticateOrganizer(code: string, token: string) {
  const session = await getSessionByCode(code);

  if (!token || hashToken(token) !== session.organizerTokenHash) {
    throw new HttpError(
      401,
      'UNAUTHORIZED',
      'El token de organizador no es válido.',
    );
  }

  return session;
}

export async function createChallenge(
  code: string,
  token: string,
  input: { title: string; description?: string; category?: string },
) {
  const session = await authenticateOrganizer(code, token);
  const title = normalizeName(input.title, 120, 'El reto');
  const description = input.description?.trim() || null;
  const category = input.category?.trim() || null;

  if (description && description.length > 500) {
    throw new HttpError(
      400,
      'INVALID_CHALLENGE',
      'La descripción no puede superar 500 caracteres.',
    );
  }

  if (category && category.length > 40) {
    throw new HttpError(
      400,
      'INVALID_CHALLENGE',
      'La categoría no puede superar 40 caracteres.',
    );
  }

  const challenge = await prisma.challenge.create({
    data: {
      sessionId: session.id,
      title,
      description,
      category,
    },
  });

  await refreshReadiness(session.id);

  return challenge;
}

export async function importStoredChallenges(code: string, token: string) {
  const session = await authenticateOrganizer(code, token);

  const existing = await prisma.challenge.findMany({
    where: { sessionId: session.id },
    select: { title: true },
  });
  const existingTitles = new Set(
    existing.map((challenge) => challenge.title.trim().toLowerCase()),
  );

  const toCreate = STORED_CHALLENGES.filter(
    (challenge) => !existingTitles.has(challenge.title.trim().toLowerCase()),
  );

  if (toCreate.length > 0) {
    await prisma.$transaction(
      toCreate.map((challenge) =>
        prisma.challenge.create({
          data: {
            sessionId: session.id,
            title: challenge.title,
            description: challenge.description,
            category: challenge.category,
          },
        }),
      ),
    );
  }

  await refreshReadiness(session.id);

  const snapshot = await buildSnapshotById(session.id);
  emitSnapshot(session.id, snapshot);

  return { created: toCreate.length, snapshot };
}

export async function setChallengeActive(
  code: string,
  token: string,
  challengeId: string,
  isActive: boolean,
) {
  const session = await authenticateOrganizer(code, token);

  const challenge = await prisma.challenge.findFirst({
    where: { id: challengeId, sessionId: session.id },
  });

  if (!challenge) {
    throw new HttpError(404, 'CHALLENGE_NOT_FOUND', 'El reto no existe.');
  }

  const updated = await prisma.challenge.update({
    where: { id: challenge.id },
    data: { isActive },
  });

  await refreshReadiness(session.id);

  return updated;
}

export async function setParticipantActive(
  sessionId: string,
  participantId: string,
  isActive: boolean,
): Promise<{ snapshot: SessionSnapshot }> {
  const session = await prisma.session.findUnique({ where: { id: sessionId } });

  if (!session) {
    throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
  }

  if (!PARTICIPATION_EDITABLE_STATUSES.has(session.status)) {
    throw new HttpError(
      409,
      'INVALID_STATUS',
      'Solo puedes cambiar la participación antes de iniciar o al finalizar el juego.',
    );
  }

  const participant = await prisma.participant.findFirst({
    where: { id: participantId, sessionId },
  });

  if (!participant) {
    throw new HttpError(404, 'PARTICIPANT_NOT_FOUND', 'El participante no existe.');
  }

  const updated =
    participant.isActive === isActive
      ? participant
      : await prisma.participant.update({
          where: { id: participant.id },
          data: { isActive },
        });

  await refreshReadiness(sessionId);

  const snapshot = await buildSnapshotById(sessionId);

  emitParticipantUpdated(sessionId, {
    id: updated.id,
    name: updated.name,
    isActive: updated.isActive,
    connectionStatus: updated.connectionStatus as 'connected' | 'disconnected',
  });
  emitSnapshot(sessionId, snapshot);

  return { snapshot };
}

export async function refreshReadiness(sessionId: string) {
  const session = await prisma.session.findUnique({ where: { id: sessionId } });
  if (!session || (session.status !== 'WAITING' && session.status !== 'READY')) {
    return session;
  }

  const [participantCount, challengeCount] = await Promise.all([
    prisma.participant.count({
      where: { sessionId, isActive: true },
    }),
    prisma.challenge.count({
      where: { sessionId, isActive: true },
    }),
  ]);

  const nextStatus =
    participantCount >= 2 && challengeCount >= 1 ? 'READY' : 'WAITING';

  if (nextStatus === session.status) {
    return session;
  }

  const updated = await prisma.session.update({
    where: { id: session.id },
    data: {
      status: nextStatus,
      version: { increment: 1 },
    },
  });

  emitGameUpdated(session.id, { status: nextStatus });

  return updated;
}

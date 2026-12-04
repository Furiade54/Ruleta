import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../http/errors';
import { buildSnapshotByCode } from '../services/gameSnapshot';
import {
  createChallenge,
  createSession,
  importStoredChallenges,
  registerParticipant,
  setChallengeActive,
  updateSessionRounds,
} from '../services/sessionService';

const router = Router();

const createSessionSchema = z.object({
  name: z.string().trim().max(80).optional(),
  totalRounds: z.number().int().min(1).max(20).optional(),
});

const updateSessionSchema = z.object({
  totalRounds: z.number().int().min(1).max(20),
});

const registerParticipantSchema = z.object({
  name: z.string().trim().min(1).max(40),
});

const createChallengeSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  category: z.string().trim().max(40).optional(),
});

const updateChallengeSchema = z.object({
  isActive: z.boolean(),
});

type AsyncHandler = (request: Request, response: Response) => Promise<void>;

function asyncRoute(handler: AsyncHandler) {
  return (request: Request, response: Response, next: NextFunction) => {
    handler(request, response).catch(next);
  };
}

function requireBearerToken(request: Request): string {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new HttpError(
      401,
      'UNAUTHORIZED',
      'Falta el token de autorización.',
    );
  }
  return header.slice('Bearer '.length).trim();
}

function requireParam(request: Request, name: string): string {
  const value = request.params[name];
  if (typeof value !== 'string' || !value) {
    throw new HttpError(400, 'INVALID_PARAM', `El parámetro ${name} es inválido.`);
  }
  return value;
}

router.post(
  '/',
  asyncRoute(async (request, response) => {
    const input = createSessionSchema.parse(request.body ?? {});
    const { session, organizerToken } = await createSession(input);

    response.status(201).json({
      session: {
        code: session.code,
        name: session.name,
        status: session.status,
      },
      organizerToken,
    });
  }),
);

router.get(
  '/:code',
  asyncRoute(async (request, response) => {
    const snapshot = await buildSnapshotByCode(requireParam(request, 'code'));
    response.json({ snapshot });
  }),
);

router.patch(
  '/:code',
  asyncRoute(async (request, response) => {
    const token = requireBearerToken(request);
    const input = updateSessionSchema.parse(request.body ?? {});
    const snapshot = await updateSessionRounds(
      requireParam(request, 'code'),
      token,
      input.totalRounds,
    );

    response.json({ snapshot });
  }),
);

router.post(
  '/:code/participants',
  asyncRoute(async (request, response) => {
    const input = registerParticipantSchema.parse(request.body ?? {});
    const { participant, accessToken } = await registerParticipant(
      requireParam(request, 'code'),
      input.name,
    );

    response.status(201).json({
      participant: {
        id: participant.id,
        name: participant.name,
      },
      accessToken,
    });
  }),
);

router.post(
  '/:code/challenges',
  asyncRoute(async (request, response) => {
    const token = requireBearerToken(request);
    const input = createChallengeSchema.parse(request.body ?? {});
    const challenge = await createChallenge(
      requireParam(request, 'code'),
      token,
      input,
    );

    response.status(201).json({
      challenge: {
        id: challenge.id,
        title: challenge.title,
        description: challenge.description,
        category: challenge.category,
        isActive: challenge.isActive,
      },
    });
  }),
);

router.post(
  '/:code/challenges/stored',
  asyncRoute(async (request, response) => {
    const token = requireBearerToken(request);
    const result = await importStoredChallenges(
      requireParam(request, 'code'),
      token,
    );

    response.json({
      created: result.created,
      snapshot: result.snapshot,
    });
  }),
);

router.patch(
  '/:code/challenges/:challengeId',
  asyncRoute(async (request, response) => {
    const token = requireBearerToken(request);
    const input = updateChallengeSchema.parse(request.body ?? {});
    const challenge = await setChallengeActive(
      requireParam(request, 'code'),
      token,
      requireParam(request, 'challengeId'),
      input.isActive,
    );

    response.json({
      challenge: {
        id: challenge.id,
        title: challenge.title,
        description: challenge.description,
        category: challenge.category,
        isActive: challenge.isActive,
      },
    });
  }),
);

export default router;

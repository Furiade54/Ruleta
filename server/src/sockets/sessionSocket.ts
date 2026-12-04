import type { Server } from 'socket.io';
import { z } from 'zod';
import { SOCKET_EVENTS, type SessionSnapshot } from '@ruleta/shared';
import { HttpError, toErrorResponse } from '../http/errors';
import { prisma } from '../lib/prisma';
import { hashToken } from '../lib/tokens';
import { emitParticipantUpdated } from '../realtime/hub';
import { sessionRooms } from '../realtime/rooms';
import {
  annulParticipation,
  closeVoting,
  finishGame,
  pauseGame,
  rematchGame,
  resolveChallenge,
  resumeGame,
  spinChallenge,
  spinParticipants,
  startGame,
  submitVote,
} from '../services/gameService';
import { setParticipantActive } from '../services/sessionService';
import { buildSnapshotByCode } from '../services/gameSnapshot';

const joinSchema = z.object({
  code: z.string().trim().min(1),
  role: z.enum(['participant', 'display', 'admin']),
  participantToken: z.string().optional(),
  organizerToken: z.string().optional(),
});

const operationSchema = z.object({
  operationId: z.string().trim().min(1),
});

const resolveChallengeSchema = operationSchema.extend({
  assignmentId: z.string().trim().min(1),
  resolution: z.enum(['COMPLETED', 'SKIPPED', 'REASSIGN']),
  challengeId: z.string().trim().min(1).optional(),
});

const voteSchema = operationSchema.extend({
  score: z.number().int().min(1).max(10),
});

const annulSchema = operationSchema.extend({
  reason: z.string().trim().min(1).max(200),
});

const participantActiveSchema = z.object({
  isActive: z.boolean(),
});

const adminParticipantActiveSchema = participantActiveSchema.extend({
  participantId: z.string().trim().min(1),
});

interface AckResponse {
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

type Ack = (response: AckResponse) => void;

function requireAdminSession(socket: {
  data: Record<string, unknown>;
}): string {
  const sessionId = socket.data.sessionId;
  if (typeof sessionId !== 'string') {
    throw new HttpError(401, 'NOT_JOINED', 'No estás dentro de una sesión.');
  }
  if (socket.data.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Se requiere el rol de organizador.');
  }
  return sessionId;
}

function requireParticipantSession(socket: {
  data: Record<string, unknown>;
}): { sessionId: string; participantId: string } {
  const sessionId = socket.data.sessionId;
  const participantId = socket.data.participantId;

  if (typeof sessionId !== 'string' || typeof participantId !== 'string') {
    throw new HttpError(401, 'NOT_JOINED', 'No estás dentro de una sesión.');
  }

  return { sessionId, participantId };
}

async function runSocketAction(
  ack: Ack | undefined,
  action: () => Promise<{ snapshot: SessionSnapshot }>,
): Promise<void> {
  try {
    const data = await action();
    ack?.({ ok: true, data });
  } catch (error) {
    const { body } = toErrorResponse(error);
    ack?.({ ok: false, error: body.error });
  }
}

export function registerSessionSocket(io: Server): void {
  io.on('connection', (socket) => {
    socket.on(
      SOCKET_EVENTS.sessionJoin,
      async (payload: unknown, ack?: Ack) => {
        try {
          const input = joinSchema.parse(payload);
          const session = await prisma.session.findUnique({
            where: { code: input.code.toUpperCase() },
          });

          if (!session) {
            throw new HttpError(404, 'SESSION_NOT_FOUND', 'La sesión no existe.');
          }

          socket.join(sessionRooms.all(session.id));

          let participantId: string | undefined;

          if (input.role === 'admin') {
            if (
              !input.organizerToken ||
              hashToken(input.organizerToken) !== session.organizerTokenHash
            ) {
              throw new HttpError(
                401,
                'UNAUTHORIZED',
                'El token de organizador no es válido.',
              );
            }
            socket.join(sessionRooms.admin(session.id));
          } else if (input.role === 'display') {
            socket.join(sessionRooms.display(session.id));
          } else {
            const participant = await prisma.participant.findFirst({
              where: {
                sessionId: session.id,
                accessTokenHash: hashToken(input.participantToken ?? ''),
              },
            });

            if (!participant) {
              throw new HttpError(
                401,
                'UNAUTHORIZED',
                'El token de participante no es válido.',
              );
            }

            participantId = participant.id;
            socket.join(sessionRooms.participant(participant.id));

            if (participant.connectionStatus !== 'connected') {
              const updated = await prisma.participant.update({
                where: { id: participant.id },
                data: { connectionStatus: 'connected' },
              });
              emitParticipantUpdated(session.id, {
                id: updated.id,
                name: updated.name,
                isActive: updated.isActive,
                connectionStatus: 'connected',
              });
            }
          }

          socket.data.sessionId = session.id;
          socket.data.role = input.role;
          socket.data.participantId = participantId;

          const snapshot = await buildSnapshotByCode(session.code);
          socket.emit(SOCKET_EVENTS.stateSync, snapshot);
          ack?.({ ok: true, data: { snapshot } });
        } catch (error) {
          const { body } = toErrorResponse(error);
          ack?.({ ok: false, error: body.error });
        }
      },
    );

    socket.on(SOCKET_EVENTS.gameStart, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = operationSchema.parse(payload);
        return startGame(sessionId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.wheelSpin, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const { sessionId, participantId } = requireParticipantSession(socket);
        const input = operationSchema.parse(payload);
        return spinParticipants(sessionId, participantId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.challengeSpin, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const { sessionId, participantId } = requireParticipantSession(socket);
        const input = operationSchema.parse(payload);
        return spinChallenge(sessionId, participantId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.challengeResolve, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = resolveChallengeSchema.parse(payload);
        return resolveChallenge(
          sessionId,
          input.assignmentId,
          input.resolution,
          input.operationId,
          input.challengeId,
        );
      });
    });

    socket.on(SOCKET_EVENTS.gamePause, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = operationSchema.parse(payload);
        return pauseGame(sessionId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.gameResume, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = operationSchema.parse(payload);
        return resumeGame(sessionId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.gameFinish, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = operationSchema.parse(payload);
        return finishGame(sessionId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.voteSubmit, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const { sessionId, participantId } = requireParticipantSession(socket);
        const input = voteSchema.parse(payload);
        return submitVote(
          sessionId,
          participantId,
          input.score,
          input.operationId,
        );
      });
    });

    socket.on(SOCKET_EVENTS.votingClose, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = operationSchema.parse(payload);
        return closeVoting(sessionId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.participationAnnul, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = annulSchema.parse(payload);
        return annulParticipation(sessionId, input.reason, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.gameRematch, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const sessionId = requireAdminSession(socket);
        const input = operationSchema.parse(payload);
        return rematchGame(sessionId, input.operationId);
      });
    });

    socket.on(SOCKET_EVENTS.participantSetActive, (payload: unknown, ack?: Ack) => {
      void runSocketAction(ack, () => {
        const { sessionId, participantId } = requireParticipantSession(socket);
        const input = participantActiveSchema.parse(payload);
        return setParticipantActive(sessionId, participantId, input.isActive);
      });
    });

    socket.on(
      SOCKET_EVENTS.participantSetActiveAdmin,
      (payload: unknown, ack?: Ack) => {
        void runSocketAction(ack, () => {
          const sessionId = requireAdminSession(socket);
          const input = adminParticipantActiveSchema.parse(payload);
          return setParticipantActive(
            sessionId,
            input.participantId,
            input.isActive,
          );
        });
      },
    );

    socket.on('disconnect', async () => {
      const participantId = socket.data.participantId as string | undefined;
      const sessionId = socket.data.sessionId as string | undefined;

      if (!participantId || !sessionId) {
        return;
      }

      try {
        const participant = await prisma.participant.update({
          where: { id: participantId },
          data: { connectionStatus: 'disconnected' },
        });
        emitParticipantUpdated(sessionId, {
          id: participant.id,
          name: participant.name,
          isActive: participant.isActive,
          connectionStatus: 'disconnected',
        });
      } catch (error) {
        console.error('[socket] no se pudo actualizar la desconexión', error);
      }
    });
  });
}

import { io, type Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type SessionJoinPayload,
  type SessionJoinResult,
  type SessionSnapshot,
} from '@ruleta/shared';
import { ApiError } from './api';

export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:3001';

interface JoinResponse {
  ok: boolean;
  data?: SessionJoinResult;
  error?: {
    code: string;
    message: string;
  };
}

export function connectToSession(
  payload: SessionJoinPayload,
): Promise<{ socket: Socket; snapshot: SessionSnapshot }> {
  return new Promise((resolve, reject) => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket'],
    });

    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      socket.disconnect();
      reject(
        new ApiError(
          'SOCKET_TIMEOUT',
          'No se pudo conectar con el servidor de la sesión.',
        ),
      );
    }, 10000);

    socket.on('connect_error', (error) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeout);
      socket.disconnect();
      reject(new ApiError('SOCKET_ERROR', error.message));
    });

    socket.on('connect', () => {
      socket.emit(
        SOCKET_EVENTS.sessionJoin,
        payload,
        (response: JoinResponse) => {
          if (settled) {
            return;
          }
          settled = true;
          window.clearTimeout(timeout);

          if (!response.ok || !response.data) {
            socket.disconnect();
            reject(
              new ApiError(
                response.error?.code ?? 'JOIN_FAILED',
                response.error?.message ?? 'No se pudo entrar a la sesión.',
              ),
            );
            return;
          }

          resolve({ socket, snapshot: response.data.snapshot });
        },
      );
    });
  });
}

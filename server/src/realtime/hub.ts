import type { Server } from 'socket.io';
import {
  SOCKET_EVENTS,
  type ParticipantView,
  type SessionSnapshot,
} from '@ruleta/shared';
import { sessionRooms } from './rooms';

let io: Server | null = null;

export function initRealtime(server: Server): void {
  io = server;
}

function emitToDisplayAndAdmin(
  sessionId: string,
  event: string,
  payload: unknown,
): void {
  io?.to(sessionRooms.display(sessionId))
    .to(sessionRooms.admin(sessionId))
    .emit(event, payload);
}

export function emitParticipantRegistered(
  sessionId: string,
  participant: ParticipantView,
): void {
  emitToDisplayAndAdmin(sessionId, SOCKET_EVENTS.participantRegistered, participant);
}

export function emitParticipantUpdated(
  sessionId: string,
  participant: ParticipantView,
): void {
  emitToDisplayAndAdmin(sessionId, SOCKET_EVENTS.participantUpdated, participant);
}

export function emitGameUpdated(
  sessionId: string,
  payload: Record<string, unknown>,
): void {
  emitToDisplayAndAdmin(sessionId, SOCKET_EVENTS.gameUpdated, payload);
}

export function emitSnapshot(sessionId: string, snapshot: SessionSnapshot): void {
  io?.to(sessionRooms.all(sessionId)).emit(SOCKET_EVENTS.stateSync, snapshot);
}

export function emitGameEvent(
  sessionId: string,
  event: { type: string; payload: Record<string, unknown> },
): void {
  io?.to(sessionRooms.all(sessionId)).emit(event.type, event.payload);
}

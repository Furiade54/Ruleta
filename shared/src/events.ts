import type { SessionSnapshot } from './domain';

export const SOCKET_EVENTS = {
  sessionJoin: 'session:join',
  stateSync: 'state:sync',
  participantRegistered: 'participant:registered',
  participantUpdated: 'participant:updated',
  participantRemoved: 'participant:removed',
  gameStarted: 'game:started',
  gameStart: 'game:start',
  gamePaused: 'game:paused',
  gamePause: 'game:pause',
  gameResumed: 'game:resumed',
  gameResume: 'game:resume',
  gameFinish: 'game:finish',
  challengeResolve: 'challenge:resolve',
  turnActivated: 'turn:activated',
  wheelSpin: 'wheel:spin',
  wheelResult: 'wheel:result',
  challengeCreate: 'challenge:create',
  challengeUpdate: 'challenge:update',
  challengeActivated: 'challenge:activated',
  challengeSpin: 'challenge:spin',
  challengeAssigned: 'challenge:assigned',
  challengeCompleted: 'challenge:completed',
  challengeReassigned: 'challenge:reassigned',
  challengeSkipped: 'challenge:skipped',
  votingStarted: 'voting:started',
  voteSubmit: 'vote:submit',
  voteSubmitted: 'vote:submitted',
  votingClose: 'voting:close',
  votingClosed: 'voting:closed',
  participationAnnul: 'participation:annul',
  participationAnnulled: 'participation:annulled',
  turnSkipped: 'turn:skipped',
  roundStarted: 'round:started',
  gameRematch: 'game:rematch',
  participantSetActive: 'participant:set-active',
  participantSetActiveAdmin: 'participant:set-active-admin',
  gameUpdated: 'game:updated',
  gameFinished: 'game:finished',
  error: 'error',
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

export type SessionRole = 'participant' | 'display' | 'admin';

export interface AckError {
  code: string;
  message: string;
}

export type Ack<T> = { ok: true; data: T } | { ok: false; error: AckError };

export interface SessionJoinPayload {
  code: string;
  role: SessionRole;
  participantToken?: string;
  organizerToken?: string;
}

export interface SessionJoinResult {
  snapshot: SessionSnapshot;
}

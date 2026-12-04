export type SessionStatus =
  | 'WAITING'
  | 'READY'
  | 'PLAYING'
  | 'PAUSED'
  | 'FINISHED';

export type SessionPhase =
  | 'SPIN_PARTICIPANTS'
  | 'SPIN_CHALLENGE'
  | 'CHALLENGE_ACTIVE';

export type TurnActivationStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type ChallengeAssignmentStatus =
  | 'ASSIGNED'
  | 'COMPLETED'
  | 'SKIPPED'
  | 'CANCELLED';

export type ConnectionStatus = 'connected' | 'disconnected';

export interface ParticipantView {
  id: string;
  name: string;
  isActive: boolean;
  connectionStatus: ConnectionStatus;
}

export interface ChallengeView {
  id: string;
  title: string;
  category: string | null;
  isActive: boolean;
}

export interface ActiveChallengeView {
  assignmentId: string;
  challengeId: string;
  title: string;
}

export interface SessionSnapshot {
  session: {
    id: string;
    code: string;
    name: string;
    status: SessionStatus;
    phase: SessionPhase | null;
    version: number;
    totalRounds: number;
    currentRound: number;
  };
  participants: ParticipantView[];
  eligibleParticipantIds: string[];
  turnHolderId: string | null;
  selectedParticipantId: string | null;
  activeChallenge: ActiveChallengeView | null;
  challenges: ChallengeView[];
  serverTime: string;
}

export interface SpinAnimation {
  operationId: string;
  sessionVersion: number;
  selectedParticipantId: string | null;
  selectedChallengeId: string | null;
  startedAt: string;
  animationDuration: number;
}

export interface WheelResultPayload {
  selectedParticipantId: string;
  startedAt: string;
  animationDuration: number;
  sessionVersion: number;
}

export interface ChallengeAssignedPayload {
  assignmentId: string;
  participantId: string;
  challengeId: string;
  title: string;
  startedAt: string;
  animationDuration: number;
  sessionVersion: number;
}

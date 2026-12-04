export type SessionStatus =
  | 'WAITING'
  | 'READY'
  | 'PLAYING'
  | 'PAUSED'
  | 'FINISHED';

export type SessionPhase =
  | 'SPIN_PARTICIPANTS'
  | 'SPIN_CHALLENGE'
  | 'CHALLENGE_ACTIVE'
  | 'VOTING';

export type TurnActivationStatus =
  | 'ACTIVE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'SKIPPED';

export type ChallengeAssignmentStatus =
  | 'ASSIGNED'
  | 'COMPLETED'
  | 'SKIPPED'
  | 'CANCELLED'
  | 'ANNULLED';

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

export interface RoundView {
  number: number;
  total: number;
  eligibleParticipantIds: string[];
}

export interface VotingParticipantView {
  participantId: string;
  name: string;
  hasVoted: boolean;
  isActive: boolean;
  connectionStatus: ConnectionStatus;
}

export interface VotingView {
  assignmentId: string;
  participantId: string;
  participantName: string;
  challengeTitle: string;
  voters: VotingParticipantView[];
  votesReceived: number;
  votesRequired: number;
}

export interface RankingEntry {
  participantId: string;
  name: string;
  position: number;
  participations: number;
  totalPoints: number;
  average: number;
}

export interface UnscoredParticipant {
  participantId: string;
  name: string;
  skipped: number;
  annulled: number;
}

export interface RankingsView {
  round: RankingEntry[];
  overall: RankingEntry[];
  unscored: UnscoredParticipant[];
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
  round: RoundView;
  voting: VotingView | null;
  rankings: RankingsView;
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

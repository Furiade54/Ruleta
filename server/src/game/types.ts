import type {
  ChallengeAssignmentStatus,
  SessionPhase,
  SessionStatus,
  TurnActivationStatus,
} from '@ruleta/shared';

export interface Participant {
  id: string;
  name: string;
  isActive: boolean;
}

export interface Turn {
  id: string;
  participantId: string;
  turnNumber: number;
}

export interface TurnActivation {
  id: string;
  turnId: string;
  activationNumber: number;
  roundNumber: number;
  status: TurnActivationStatus;
}

export interface Challenge {
  id: string;
  title: string;
  category: string | null;
  isActive: boolean;
}

export interface ChallengeAssignment {
  id: string;
  turnActivationId: string;
  participantId: string;
  challengeId: string;
  status: ChallengeAssignmentStatus;
  score: number | null;
  votesCount: number | null;
  voterIds: string[] | null;
  cancelReason: string | null;
}

export interface Vote {
  assignmentId: string;
  voterParticipantId: string;
  score: number;
}

export interface SessionState {
  id: string;
  status: SessionStatus;
  phase: SessionPhase | null;
  currentTurnActivationId: string | null;
  selectedParticipantId: string | null;
  activeChallengeAssignmentId: string | null;
  version: number;
  totalRounds: number;
  currentRound: number;
  roundEligibleIds: string[] | null;
}

export interface GameState {
  session: SessionState;
  participants: Participant[];
  turns: Turn[];
  activations: TurnActivation[];
  assignments: ChallengeAssignment[];
  challenges: Challenge[];
  votes: Vote[];
}

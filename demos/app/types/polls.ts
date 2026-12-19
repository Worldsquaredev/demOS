export enum PollType {
  SINGLE_CHOICE = 'SINGLE_CHOICE',
  MULTIPLE_CHOICE = 'MULTIPLE_CHOICE',
  RANKED_CHOICE = 'RANKED_CHOICE',
  SCALE = 'SCALE',
  OPEN_ENDED = 'OPEN_ENDED',
}

export enum PollStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  ARCHIVED = 'ARCHIVED',
}

export interface PollOption {
  id: string;
  text: string;
  description?: string | null;
  imageUrl?: string | null;
  _count?: {
    votes: number;
  };
  [key: string]: any; // For additional properties
}

export interface PollVote {
  id: string;
  pollId: string;
  optionId: string;
  userId: string;
  rank?: number | null;
  weight?: number | null;
  createdAt: Date;
  option: {
    id: string;
    text: string;
    [key: string]: any; // For additional properties
  };
  [key: string]: any; // For additional properties
}

export interface Poll {
  id: string;
  question: string;
  description?: string | null;
  type: PollType;
  status: PollStatus;
  isPublic: boolean;
  isAnonymous: boolean;
  allowMultipleVotes: boolean;
  maxVotes?: number | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdById: string;
  options: PollOption[];
  _count: {
    votes: number;
  };
  createdBy: {
    id: string;
    name: string | null;
    image: string | null;
  };
  [key: string]: any; // For additional properties
}

export interface CreatePollInput {
  question: string;
  description?: string;
  type: PollType;
  isPublic?: boolean;
  isAnonymous?: boolean;
  allowMultipleVotes?: boolean;
  maxVotes?: number | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  options: Array<{
    text: string;
    description?: string;
    imageUrl?: string;
  }>;
}

export interface UpdatePollInput extends Partial<CreatePollInput> {
  status?: PollStatus;
}

export interface VoteInput {
  pollId: string;
  optionIds: string[];
  isAnonymous?: boolean;
  metadata?: Record<string, any>;
}

export interface PollResult {
  optionId: string;
  optionText: string;
  voteCount: number;
  percentage: number;
  isWinner: boolean;
}

export interface PollWithResults extends Poll {
  results: PollResult[];
  totalVotes: number;
  userVote?: PollVote[];
}

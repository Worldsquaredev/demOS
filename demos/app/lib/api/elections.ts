import { Election, PaginatedResponse } from "@/types/elections";
import {
  CreateElectionInput,
  UpdateElectionInput,
  CandidateInput,
  UpdateCandidateInput,
  VoteInput,
  ElectionFilters,
} from "@/lib/validations/elections";

const API_BASE_URL = '/api/elections';

// Error bodies are {error} on most routes and {message} on the status
// route — read both.
async function readError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => ({}));
  return new Error(body.error || body.message || fallback);
}

export async function createElection(data: CreateElectionInput): Promise<Election> {
  const response = await fetch(API_BASE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to create election');
  }

  return response.json();
}

export async function updateElection(id: string, data: UpdateElectionInput): Promise<Election> {
  const response = await fetch(`${API_BASE_URL}/${id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to update election');
  }

  return response.json();
}

export async function deleteElection(id: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/${id}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to delete election');
  }
}

export async function getElections(filters: Partial<ElectionFilters> = {}): Promise<PaginatedResponse<Election>> {
  const params = new URLSearchParams();

  if (filters.status) params.append('status', filters.status);
  if (filters.search) params.append('search', filters.search);
  if (filters.sortBy) params.append('sort', filters.sortBy);
  params.append('page', filters.page?.toString() || '1');
  params.append('limit', filters.limit?.toString() || '10');

  const response = await fetch(`${API_BASE_URL}?${params.toString()}`);

  if (!response.ok) {
    throw await readError(response, 'Failed to fetch elections');
  }

  return response.json();
}

export async function getElectionById(id: string): Promise<Election> {
  const response = await fetch(`${API_BASE_URL}/${id}`);

  if (!response.ok) {
    throw await readError(response, 'Failed to fetch election');
  }

  return response.json();
}

export async function getElectionResults(id: string): Promise<{
  electionId: string;
  totalVotes: number;
  method?: string;
  winners?: string[];
  tied?: boolean;
  explanation?: string;
  rounds?: any[];
  results: Array<{
    candidateId: string;
    votes: number;
    isWinner: boolean;
    percentage: number;
    candidate: {
      id: string;
      name?: string;
      imageUrl?: string | null;
    };
  }>;
  calculatedAt: string;
}> {
  const response = await fetch(`${API_BASE_URL}/${id}/results`);

  if (!response.ok) {
    throw await readError(response, 'Failed to fetch election results');
  }

  return response.json();
}

export async function createCandidate(
  electionId: string,
  data: CandidateInput
): Promise<CandidateInput & { id: string; approved?: boolean; isMine?: boolean }> {
  const response = await fetch(`${API_BASE_URL}/${electionId}/candidates`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to create candidate');
  }

  return response.json();
}

export async function updateCandidate(
  electionId: string,
  candidateId: string,
  data: UpdateCandidateInput
): Promise<CandidateInput & { id: string; approved?: boolean; isMine?: boolean }> {
  const response = await fetch(`${API_BASE_URL}/${electionId}/candidates/${candidateId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to update candidate');
  }

  return response.json();
}

export async function deleteCandidate(electionId: string, candidateId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/${electionId}/candidates/${candidateId}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to delete candidate');
  }
}

export async function castVote(electionId: string, data: VoteInput): Promise<any> {
  const response = await fetch(`${API_BASE_URL}/${electionId}/votes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to cast vote');
  }

  return response.json();
}

// The votes resource is per-election — GET returns the caller's own
// ballot (their receipt) and DELETE withdraws it while the window is
// open. There is no /votes/me subroute.
export async function getMyVote(electionId: string): Promise<(VoteInput & { id: string; createdAt: string }) | null> {
  const response = await fetch(`${API_BASE_URL}/${electionId}/votes`);

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw await readError(response, 'Failed to fetch your vote');
  }

  return response.json();
}

export async function deleteVote(electionId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/${electionId}/votes`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw await readError(response, 'Failed to delete vote');
  }
}

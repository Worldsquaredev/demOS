export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
}

export interface SubmissionComment {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  user: User;
  replies?: SubmissionComment[];
  parentId?: string | null;
}

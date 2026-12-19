'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { Submission, SubmissionStatus, SubmissionType } from '@/types/submission';

interface SubmissionContextType {
  submissions: Submission[];
  loading: boolean;
  error: string | null;
  currentSubmission: Submission | null;
  fetchSubmissions: (filters?: SubmissionFilters) => Promise<void>;
  getSubmission: (id: string) => Promise<Submission | null>;
  createSubmission: (data: CreateSubmissionData) => Promise<Submission>;
  updateSubmission: (id: string, data: UpdateSubmissionData) => Promise<Submission>;
  deleteSubmission: (id: string) => Promise<void>;
  submitToInstitution: (id: string, institutionId: string) => Promise<Submission>;
  exportSubmission: (id: string, format: 'pdf' | 'docx' | 'html' | 'markdown', download?: boolean) => Promise<Blob>;
}

interface SubmissionFilters {
  status?: SubmissionStatus;
  type?: SubmissionType;
  page?: number;
  limit?: number;
}

interface CreateSubmissionData {
  document: any;
  type: SubmissionType;
  recipients?: Array<{ email: string; role: string }>;
  relatedTo?: { type: string; id: string };
}

type UpdateSubmissionData = Partial<Omit<CreateSubmissionData, 'type'>> & {
  status?: SubmissionStatus;
};

const SubmissionContext = createContext<SubmissionContextType | null>(null);

export function SubmissionProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [currentSubmission, setCurrentSubmission] = useState<Submission | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSubmissions = useCallback(async (filters: SubmissionFilters = {}) => {
    if (!session) return;
    
    setLoading(true);
    setError(null);
    
    try {
      const params = new URLSearchParams();
      if (filters.status) params.append('status', filters.status);
      if (filters.type) params.append('type', filters.type);
      if (filters.page) params.append('page', filters.page.toString());
      if (filters.limit) params.append('limit', filters.limit.toString());
      
      const response = await fetch(`/api/submissions?${params.toString()}`);
      
      if (!response.ok) {
        throw new Error('Failed to fetch submissions');
      }
      
      const data = await response.json();
      setSubmissions(data.data || []);
    } catch (err) {
      console.error('Error fetching submissions:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch submissions');
    } finally {
      setLoading(false);
    }
  }, [session]);

  const getSubmission = useCallback(async (id: string): Promise<Submission | null> => {
    if (!session) return null;
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/submissions/${id}`);
      
      if (!response.ok) {
        if (response.status === 404) return null;
        throw new Error('Failed to fetch submission');
      }
      
      const data = await response.json();
      setCurrentSubmission(data);
      return data;
    } catch (err) {
      console.error('Error fetching submission:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch submission');
      return null;
    } finally {
      setLoading(false);
    }
  }, [session]);

  const createSubmission = useCallback(async (data: CreateSubmissionData): Promise<Submission> => {
    if (!session) throw new Error('Not authenticated');
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch('/api/submissions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create submission');
      }
      
      const newSubmission = await response.json();
      setSubmissions(prev => [newSubmission, ...prev]);
      return newSubmission;
    } catch (err) {
      console.error('Error creating submission:', err);
      setError(err instanceof Error ? err.message : 'Failed to create submission');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  const updateSubmission = useCallback(async (id: string, data: UpdateSubmissionData): Promise<Submission> => {
    if (!session) throw new Error('Not authenticated');
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/submissions/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to update submission');
      }
      
      const updatedSubmission = await response.json();
      
      setSubmissions(prev => 
        prev.map(sub => sub.id === id ? updatedSubmission : sub)
      );
      
      if (currentSubmission?.id === id) {
        setCurrentSubmission(updatedSubmission);
      }
      
      return updatedSubmission;
    } catch (err) {
      console.error('Error updating submission:', err);
      setError(err instanceof Error ? err.message : 'Failed to update submission');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session, currentSubmission]);

  const deleteSubmission = useCallback(async (id: string): Promise<void> => {
    if (!session) throw new Error('Not authenticated');
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/submissions/${id}`, {
        method: 'DELETE',
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete submission');
      }
      
      setSubmissions(prev => prev.filter(sub => sub.id !== id));
      
      if (currentSubmission?.id === id) {
        setCurrentSubmission(null);
      }
    } catch (err) {
      console.error('Error deleting submission:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete submission');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session, currentSubmission]);

  const submitToInstitution = useCallback(async (id: string, institutionId: string): Promise<Submission> => {
    if (!session) throw new Error('Not authenticated');
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/submissions/${id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ institutionId }),
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to submit to institution');
      }
      
      const result = await response.json();
      const updatedSubmission = result.submission;
      
      setSubmissions(prev => 
        prev.map(sub => sub.id === id ? updatedSubmission : sub)
      );
      
      if (currentSubmission?.id === id) {
        setCurrentSubmission(updatedSubmission);
      }
      
      return updatedSubmission;
    } catch (err) {
      console.error('Error submitting to institution:', err);
      setError(err instanceof Error ? err.message : 'Failed to submit to institution');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session, currentSubmission]);

  const exportSubmission = useCallback(async (
    id: string, 
    format: 'pdf' | 'docx' | 'html' | 'markdown' = 'pdf',
    download: boolean = true
  ): Promise<Blob> => {
    if (!session) throw new Error('Not authenticated');
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/submissions/${id}/export?format=${format}&download=${download}`);
      
      if (!response.ok) {
        const error = await response.text();
        throw new Error(error || 'Failed to export submission');
      }
      
      return await response.blob();
    } catch (err) {
      console.error('Error exporting submission:', err);
      setError(err instanceof Error ? err.message : 'Failed to export submission');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  // Initial data fetch
  useEffect(() => {
    if (session) {
      fetchSubmissions();
    }
  }, [session, fetchSubmissions]);

  const value = {
    submissions,
    loading,
    error,
    currentSubmission,
    fetchSubmissions,
    getSubmission,
    createSubmission,
    updateSubmission,
    deleteSubmission,
    submitToInstitution,
    exportSubmission,
  };

  return (
    <SubmissionContext.Provider value={value}>
      {children}
    </SubmissionContext.Provider>
  );
}

export function useSubmissions() {
  const context = useContext(SubmissionContext);
  if (!context) {
    throw new Error('useSubmissions must be used within a SubmissionProvider');
  }
  return context;
}

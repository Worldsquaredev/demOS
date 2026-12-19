import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CreateProposalInput,
  CreateSectionInput,
  Proposal,
  ProposalSection,
  UpdateProposalInput,
  UpdateSectionInput,
  AddCollaboratorInput,
  UpdateCollaboratorInput,
} from '@/types/proposals';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';

const API_BASE = '/api/proposals';

// Helper function to handle API errors
const handleApiError = (error: any, defaultMessage: string) => {
  console.error('API Error:', error);
  const message = error.message || defaultMessage;
  toast.error(message);
  throw new Error(message);
};

export function useProposals() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();

  // Fetch all proposals for the current user
  const { data: proposals = [], isLoading } = useQuery<Proposal[]>({
    queryKey: ['proposals'],
    queryFn: async () => {
      if (!session?.user?.email) return [];
      // Try HybridStorage first
      try {
        const cached = await proposalStorage.getAll();
        if (Array.isArray(cached) && cached.length > 0) {
          return cached;
        }
      } catch (e) {
        // Ignore HybridStorage errors, fallback to API
      }
      try {
        const res = await fetch(API_BASE);
        if (!res.ok) {
          throw new Error('Failed to fetch proposals');
        }
        const proposals = await res.json();
        // Cache in HybridStorage
        try {
          for (const p of proposals) {
            await proposalStorage.put(p.id, p);
          }
        } catch {}
        return proposals;
      } catch (error) {
        handleApiError(error, 'Failed to load proposals');
        return [];
      }
    },
    enabled: !!session?.user?.email,
  });

  // Create a new proposal
  const createProposal = useMutation({
    mutationFn: async (data: CreateProposalInput) => {
      const res = await fetch(API_BASE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new Error('Failed to create proposal');
      }
      const proposal = await res.json();
      // Write to HybridStorage
      try {
        await proposalStorage.put(proposal.id, proposal);
      } catch {}
      return proposal;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      toast.success('Proposal created successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to create proposal');
    },
  });

  return {
    proposals,
    isLoading,
    createProposal: createProposal.mutateAsync,
    isCreating: createProposal.isPending,
  };
}

export function useProposal(proposalId: string) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const router = useRouter();

  // Fetch a single proposal
  const { data: proposal, isLoading } = useQuery<Proposal>({
    queryKey: ['proposal', proposalId],
    queryFn: async () => {
      if (!session?.user?.email) return null;
      // Try HybridStorage first
      try {
        const cached = await proposalStorage.get(proposalId);
        if (cached) return cached;
      } catch (e) {
        // Ignore HybridStorage errors, fallback to API
      }
      try {
        const res = await fetch(`${API_BASE}/${proposalId}`);
        if (!res.ok) {
          if (res.status === 404) {
            router.push('/proposals');
          }
          throw new Error('Failed to fetch proposal');
        }
        const proposal = await res.json();
        // Cache in HybridStorage
        try {
          await proposalStorage.put(proposalId, proposal);
        } catch {}
        return proposal;
      } catch (error) {
        handleApiError(error, 'Failed to load proposal');
        return null;
      }
    },
    enabled: !!session?.user?.email && !!proposalId,
  });

  // Update a proposal
  const updateProposal = useMutation({
    mutationFn: async (data: UpdateProposalInput) => {
      const res = await fetch(`${API_BASE}/${proposalId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to update proposal');
      }
      const updatedProposal = await res.json();
      // Write to HybridStorage
      try {
        await proposalStorage.put(proposalId, updatedProposal);
      } catch {}
      return updatedProposal;
    },
    onSuccess: (updatedProposal) => {
      queryClient.setQueryData(['proposal', proposalId], updatedProposal);
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      toast.success('Proposal updated successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to update proposal');
    },
  });

  // Delete a proposal
  const deleteProposal = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/${proposalId}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        throw new Error('Failed to delete proposal');
      }
      // Remove from HybridStorage
      try {
        await proposalStorage.delete(proposalId);
      } catch {}
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      router.push('/proposals');
      toast.success('Proposal deleted successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to delete proposal');
    },
  });

  // Create a new section
  const createSection = useMutation({
    mutationFn: async (data: CreateSectionInput) => {
      const res = await fetch(`${API_BASE}/${proposalId}/sections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to create section');
      }

      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
      toast.success('Section created successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to create section');
    },
  });

  // Update a section
  const updateSection = useMutation({
    mutationFn: async ({
      sectionId,
      data,
    }: {
      sectionId: string;
      data: UpdateSectionInput;
    }) => {
      const res = await fetch(
        `${API_BASE}/${proposalId}/sections/${sectionId}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(data),
        }
      );

      if (!res.ok) {
        const error = await res.json();
        if (res.status === 423) {
          // Section is locked
          throw error;
        }
        throw new Error(error.message || 'Failed to update section');
      }

      return res.json();
    },
    onSuccess: (updatedSection) => {
      queryClient.setQueryData<Proposal>(['proposal', proposalId], (old) => {
        if (!old) return old;
        return {
          ...old,
          sections: old.sections.map((section) =>
            section.id === updatedSection.id
              ? { ...section, ...updatedSection }
              : section
          ),
        };
      });
    },
    onError: (error: any) => {
      if (error.error === 'Section is locked') {
        toast.error(
          `This section is currently being edited by ${error.lockedBy.name}`
        );
      } else {
        handleApiError(error, 'Failed to update section');
      }
    },
  });

  // Delete a section
  const deleteSection = useMutation({
    mutationFn: async (sectionId: string) => {
      const res = await fetch(
        `${API_BASE}/${proposalId}/sections/${sectionId}`,
        {
          method: 'DELETE',
        }
      );

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to delete section');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
      toast.success('Section deleted successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to delete section');
    },
  });

  // Add a collaborator
  const addCollaborator = useMutation({
    mutationFn: async (data: AddCollaboratorInput) => {
      const res = await fetch(`${API_BASE}/${proposalId}/collaborators`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to add collaborator');
      }

      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
      toast.success('Collaborator added successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to add collaborator');
    },
  });

  // Update a collaborator
  const updateCollaborator = useMutation({
    mutationFn: async ({
      collaboratorId,
      data,
    }: {
      collaboratorId: string;
      data: UpdateCollaboratorInput;
    }) => {
      const res = await fetch(
        `${API_BASE}/${proposalId}/collaborators/${collaboratorId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(data),
        }
      );

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to update collaborator');
      }

      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
      toast.success('Collaborator updated successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to update collaborator');
    },
  });

  // Remove a collaborator
  const removeCollaborator = useMutation({
    mutationFn: async (collaboratorId: string) => {
      const res = await fetch(
        `${API_BASE}/${proposalId}/collaborators/${collaboratorId}`,
        {
          method: 'DELETE',
        }
      );

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to remove collaborator');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
      toast.success('Collaborator removed successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to remove collaborator');
    },
  });

  // Create a new version
  const createVersion = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/${proposalId}/versions`, {
        method: 'POST',
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to create version');
      }

      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] });
      toast.success('Version created successfully');
    },
    onError: (error) => {
      handleApiError(error, 'Failed to create version');
    },
  });

  return {
    proposal,
    isLoading,
    updateProposal: updateProposal.mutateAsync,
    isUpdating: updateProposal.isPending,
    deleteProposal: deleteProposal.mutateAsync,
    isDeleting: deleteProposal.isPending,
    createSection: createSection.mutateAsync,
    isCreatingSection: createSection.isPending,
    updateSection: updateSection.mutateAsync,
    isUpdatingSection: updateSection.isPending,
    deleteSection: deleteSection.mutateAsync,
    isDeletingSection: deleteSection.isPending,
    addCollaborator: addCollaborator.mutateAsync,
    isAddingCollaborator: addCollaborator.isPending,
    updateCollaborator: updateCollaborator.mutateAsync,
    isUpdatingCollaborator: updateCollaborator.isPending,
    removeCollaborator: removeCollaborator.mutateAsync,
    isRemovingCollaborator: removeCollaborator.isPending,
    createVersion: createVersion.mutateAsync,
    isCreatingVersion: createVersion.isPending,
  };
}

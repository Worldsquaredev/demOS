import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useAIAssistantContext } from '@/components/ai/ai-assistant-provider';

// Internal section type with all properties
type InternalProposalSection = {
  id: string;
  title: string;
  content: string;
  isExpanded: boolean;
};

// Public section type for the onSave callback
export type ProposalSection = {
  title: string;
  content: string;
};

type PartialProposalSection = {
  id?: string;
  title: string;
  content: string;
  isExpanded?: boolean;
};

const ensureSections = (sections: PartialProposalSection[]): InternalProposalSection[] => {
  return sections.map(section => ({
    id: section.id || `section-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    title: section.title,
    content: section.content || '',
    isExpanded: section.isExpanded !== undefined ? section.isExpanded : true,
  }));
};

// Convert internal sections to external format (without internal fields)
const toExternalSections = (sections: InternalProposalSection[]): ProposalSection[] => {
  return sections.map(({ title, content }) => ({
    title,
    content,
  }));
};

export function useProposalEditor(initialSections: PartialProposalSection[] = []) {
  const [sections, setSections] = useState<InternalProposalSection[]>(() => 
    ensureSections(initialSections)
  );
  const [activeSectionId, setActiveSectionId] = useState<string | null>(
    initialSections[0]?.id || null
  );
  const [isAIExpanded, setIsAIExpanded] = useState(false);
  const [isAILoading, setIsAILoading] = useState(false);
  const { generate, isInitialized } = useAIAssistantContext();

  // Update sections if initialSections changes (e.g., when a template is loaded)
  useEffect(() => {
    setSections(prevSections => {
      const newSections = ensureSections(initialSections);
      // Only update if the sections have actually changed
      if (JSON.stringify(prevSections) !== JSON.stringify(newSections)) {
        return newSections;
      }
      return prevSections;
    });
  }, [initialSections]);
  
  // Get the active section
  const getActiveSection = useCallback(() => {
    if (!activeSectionId) return null;
    return sections.find(section => section.id === activeSectionId) || null;
  }, [sections, activeSectionId]);
  
  // Get the current active section
  const activeSection = getActiveSection();
  
  // Convert active section to external format
  const externalActiveSection = useMemo(() => {
    if (!activeSection) return null;
    return {
      title: activeSection.title,
      content: activeSection.content
    };
  }, [activeSection]);

  // Create a new section
  const addSection = useCallback((title: string = 'New Section') => {
    const newSection: InternalProposalSection = {
      id: `section-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      title,
      content: '',
      isExpanded: true,
    };
    setSections((prev) => [...prev, newSection]);
    setActiveSectionId(newSection.id);
    return newSection.id;
  }, []);

  // Remove a section
  const removeSection = useCallback((id: string) => {
    setSections((prev) => {
      const newSections = prev.filter((section) => section.id !== id);
      // If we're removing the active section, set a new active section
      if (activeSectionId === id) {
        setActiveSectionId(newSections[0]?.id || null);
      }
      return newSections;
    });
  }, [activeSectionId]);

  // Update section content
  const updateSection = useCallback((id: string, updates: Partial<InternalProposalSection>) => {
    setSections((prev) =>
      prev.map((section) =>
        section.id === id ? { ...section, ...updates } : section
      )
    );
  }, []);

  // Toggle section expansion
  const toggleSection = useCallback((id: string) => {
    setSections((prev) =>
      prev.map((section) =>
        section.id === id
          ? { ...section, isExpanded: !section.isExpanded }
          : section
      )
    );
  }, []);

  // Move section up or down
  const moveSection = useCallback((id: string, direction: 'up' | 'down') => {
    setSections((prev) => {
      const index = prev.findIndex((section) => section.id === id);
      if (index === -1) return prev;

      const newIndex = direction === 'up' ? index - 1 : index + 1;
      if (newIndex < 0 || newIndex >= prev.length) return prev;

      const newSections = [...prev];
      [newSections[index], newSections[newIndex]] = [
        newSections[newIndex],
        newSections[index],
      ];
      return newSections;
    });
  }, []);

  // AI-assisted content generation
  const generateWithAI = useCallback(
    async (prompt: string, context: string = '') => {
      if (!isInitialized || !activeSectionId) return '';

      setIsAILoading(true);
      try {
        const systemPrompt = `You are a helpful assistant that helps write and improve proposal sections. 
The user is working on a section titled "${activeSection?.title || 'Untitled'}".
${context ? `Context: ${context}\n\n` : ''}
Please provide a well-written response that matches the user's request.`;

        const response = await generate(prompt, [
          { role: 'system', content: systemPrompt },
        ]);

        return response;
      } catch (error) {
        console.error('Error generating content with AI:', error);
        return '';
      } finally {
        setIsAILoading(false);
      }
    },
    [activeSection?.title, activeSectionId, generate, isInitialized]
  );

  // Generate a section with AI
  const generateSection = useCallback(
    async (prompt: string) => {
      if (!activeSectionId) return;

      const aiContent = await generateWithAI(
        `Please generate content for a proposal section about: ${prompt}`
      );

      if (aiContent) {
        updateSection(activeSectionId, { content: aiContent });
      }
    },
    [activeSectionId, generateWithAI, updateSection]
  );

  // Improve existing content
  const improveContent = useCallback(
    async (instruction: string) => {
      if (!activeSection || !activeSection.content) return;

      const aiContent = await generateWithAI(
        `Please improve the following content based on this instruction: ${instruction}\n\nCurrent content:\n${activeSection.content}`
      );

      if (aiContent) {
        updateSection(activeSection.id, { content: aiContent });
      }
    },
    [activeSection, generateWithAI, updateSection]
  );

  // Toggle AI assistant
  const toggleAI = useCallback(() => {
    setIsAIExpanded((prev) => !prev);
  }, []);

  // Generate a title for a new section based on content
  const generateTitle = useCallback(async (content: string): Promise<string> => {
    if (!isInitialized) return 'New Section';

    try {
      const response = await generate(
        `Generate a concise, descriptive title (3-7 words) for a proposal section with this content:\n\n${content.substring(0, 500)}`
      );
      
      // Clean up the response to just get the title
      let title = response.trim();
      // Remove quotes if present
      title = title.replace(/^["']|["']$/g, '');
      // Take only the first line
      title = title.split('\n')[0];
      // Limit length
      if (title.length > 50) {
        title = title.substring(0, 47) + '...';
      }
      
      return title || 'New Section';
    } catch (error) {
      console.error('Error generating title:', error);
      return 'New Section';
    }
  }, [generate, isInitialized]);

  return {
    sections: toExternalSections(sections),
    internalSections: sections,
    activeSectionId,
    activeSection: externalActiveSection,
    isAIExpanded,
    isAILoading,
    addSection,
    removeSection,
    updateSection,
    setActiveSectionId,
    toggleSection,
    moveSection,
    generateSection,
    improveContent,
    toggleAI,
    generateTitle,
  } as const;
}

export default useProposalEditor;

'use client';

import React, { createContext, useContext, ReactNode, useCallback, useMemo, useState } from 'react';
import { useAIAssistant } from '@/hooks/use-ai-assistant';
import { DEFAULT_MODEL, AVAILABLE_MODELS } from '@/lib/ai/config';

type AIAssistantContextType = ReturnType<typeof useAIAssistant> & {
  model: string;
  availableModels: typeof AVAILABLE_MODELS;
  setModel: (model: string) => void;
  reset: () => void;
};

const AIAssistantContext = createContext<AIAssistantContextType | undefined>(undefined);

type AIAssistantProviderProps = {
  children: ReactNode;
  defaultModel?: string;
};

export function AIAssistantProvider({
  children,
  defaultModel = DEFAULT_MODEL,
}: AIAssistantProviderProps) {
  const [model, setModelState] = useState(defaultModel);

  // Initialization is opt-in: mounting this provider must not probe the
  // local Ollama service. The assistant UI calls initialize() the first
  // time the user opens it.
  const aiAssistant = useAIAssistant({
    model,
    autoInitialize: false,
  });

  const setModel = useCallback((newModel: string) => {
    if (newModel !== model) {
      setModelState(newModel);
    }
  }, [model]);

  // Explicit retry hook for the UI — also opt-in.
  const reset = useCallback(() => {
    return aiAssistant.initialize();
  }, [aiAssistant]);

  const value = useMemo(
    () => ({
      ...aiAssistant,
      model,
      availableModels: AVAILABLE_MODELS,
      setModel,
      reset,
    }),
    [aiAssistant, model, setModel, reset]
  );

  return (
    <AIAssistantContext.Provider value={value}>
      {children}
    </AIAssistantContext.Provider>
  );
}

export const useAIAssistantContext = () => {
  const context = useContext(AIAssistantContext);
  if (context === undefined) {
    throw new Error('useAIAssistantContext must be used within an AIAssistantProvider');
  }
  return context;
};

export default AIAssistantProvider;

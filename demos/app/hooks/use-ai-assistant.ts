import { useState, useEffect, useCallback, useRef } from 'react';
import { OllamaService } from '@/lib/ai/ollama-service';
import { DEFAULT_MODEL } from '@/lib/ai/config';

type Message = {
  role: 'user' | 'assistant' | 'system';
  content: string;
};

type UseAIAssistantOptions = {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  systemPrompt?: string;
  autoInitialize?: boolean;
};

export function useAIAssistant(options: UseAIAssistantOptions = {}) {
  const {
    model = DEFAULT_MODEL,
    temperature,
    maxTokens,
    systemPrompt,
    autoInitialize = true,
  } = options;

  const [isInitialized, setIsInitialized] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isServiceAvailable, setIsServiceAvailable] = useState<boolean | null>(null);
  const [isModelAvailable, setIsModelAvailable] = useState<boolean | null>(null);
  
  const ollamaServiceRef = useRef<OllamaService | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Initialize the Ollama service
  const initialize = useCallback(async () => {
    if (isInitialized) return true;

    setIsLoading(true);
    setError(null);

    try {
      if (!ollamaServiceRef.current) {
        ollamaServiceRef.current = new OllamaService({
          model,
          temperature,
          maxTokens,
          systemPrompt,
        });
      }

      const isServiceAvailable = await ollamaServiceRef.current.checkServiceStatus();
      setIsServiceAvailable(isServiceAvailable);

      if (!isServiceAvailable) {
        throw new Error('Ollama service is not available. Please make sure Ollama is running.');
      }

      const isModelAvailable = await ollamaServiceRef.current.checkModelAvailability(model);
      setIsModelAvailable(isModelAvailable);

      if (!isModelAvailable) {
        throw new Error(
          `Model ${model} is not available. Please make sure to pull the model first.`
        );
      }

      setIsInitialized(true);
      return true;
    } catch (err) {
      console.error('Failed to initialize AI assistant:', err);
      setError(err instanceof Error ? err : new Error('Failed to initialize AI assistant'));
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [isInitialized, model, temperature, maxTokens, systemPrompt]);

  // Auto-initialize on mount if enabled
  useEffect(() => {
    if (autoInitialize) {
      initialize();
    }

    return () => {
      // Clean up any ongoing requests on unmount
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [autoInitialize, initialize]);

  // Generate a response from the AI
  const generate = useCallback(
    async (prompt: string, context: Message[] = []) => {
      if (!ollamaServiceRef.current) {
        throw new Error('AI assistant is not initialized');
      }

      setIsGenerating(true);
      setError(null);

      try {
        const response = await ollamaServiceRef.current.generate(prompt, context, {
          model,
          temperature,
          maxTokens,
          systemPrompt,
        });

        return response;
      } catch (err) {
        console.error('Error generating response:', err);
        setError(err instanceof Error ? err : new Error('Failed to generate response'));
        throw err;
      } finally {
        setIsGenerating(false);
      }
    },
    [model, temperature, maxTokens, systemPrompt]
  );

  // Generate a streaming response
  const generateStream = useCallback(
    async function* (prompt: string, context: Message[] = []) {
      if (!ollamaServiceRef.current) {
        throw new Error('AI assistant is not initialized');
      }

      setIsGenerating(true);
      setIsStreaming(true);
      setError(null);

      abortControllerRef.current = new AbortController();

      try {
        const stream = ollamaServiceRef.current.generateStream(prompt, context, {
          model,
          temperature,
          maxTokens,
          systemPrompt,
        });

        for await (const chunk of stream) {
          if (abortControllerRef.current?.signal.aborted) {
            break;
          }
          yield chunk;
        }
      } catch (err) {
        if (err instanceof Error && err.name !== 'AbortError') {
          console.error('Error in streaming response:', err);
          setError(err);
          throw err;
        }
      } finally {
        setIsGenerating(false);
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    },
    [model, temperature, maxTokens, systemPrompt]
  );

  // Abort any ongoing generation
  const abortGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsGenerating(false);
      setIsStreaming(false);
    }
  }, []);

  // Pull a model
  const pullModel = useCallback(
    async (modelToPull: string = model) => {
      if (!ollamaServiceRef.current) {
        throw new Error('AI assistant is not initialized');
      }

      setIsLoading(true);
      setError(null);

      try {
        const success = await ollamaServiceRef.current.pullModel(modelToPull);
        if (success) {
          setIsModelAvailable(true);
          if (modelToPull === model) {
            setIsInitialized(true);
          }
        }
        return success;
      } catch (err) {
        console.error('Error pulling model:', err);
        setError(err instanceof Error ? err : new Error('Failed to pull model'));
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [model]
  );

  return {
    // State
    isInitialized,
    isLoading,
    isGenerating,
    isStreaming,
    isServiceAvailable,
    isModelAvailable,
    error,
    
    // Actions
    initialize,
    generate,
    generateStream,
    abortGeneration,
    pullModel,
  };
}

export default useAIAssistant;

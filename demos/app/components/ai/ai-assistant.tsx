'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useAIAssistantContext } from './ai-assistant-provider';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Send, X, Bot, AlertCircle, CheckCircle, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';

type Message = {
  id?: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  isError?: boolean;
};

type AIAssistantProps = {
  className?: string;
  onResponse?: (response: string) => void;
  initialMessages?: Message[];
  systemPrompt?: string;
  placeholder?: string;
  disabled?: boolean;
};

export function AIAssistant({
  className,
  onResponse,
  initialMessages = [],
  systemPrompt,
  placeholder = 'Ask the AI for help with your proposal...',
  disabled = false,
}: AIAssistantProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [isExpanded, setIsExpanded] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  const {
    generate,
    generateStream,
    isGenerating,
    isStreaming,
    abortGeneration,
    error,
    isInitialized,
    isLoading,
    isServiceAvailable,
    isModelAvailable,
    initialize,
    pullModel,
    model,
    availableModels,
    setModel,
  } = useAIAssistantContext();

  // Scroll to bottom of messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Handle incoming responses
  useEffect(() => {
    if (onResponse && messages.length > 0) {
      const lastMessage = messages[messages.length - 1];
      if (lastMessage.role === 'assistant') {
        onResponse(lastMessage.content);
      }
    }
  }, [messages, onResponse]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!input.trim() || isGenerating || !isInitialized) {
      return;
    }

    const userMessage: Message = {
      role: 'user',
      content: input,
      timestamp: new Date(),
    };

    // Add user message to chat
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    
    // Create a placeholder for the assistant's response
    const assistantMessageId = Date.now();
    setMessages((prev) => [
      ...prev,
      {
        role: 'assistant',
        content: '',
        timestamp: new Date(),
        id: assistantMessageId,
      },
    ]);

    try {
      // Use streaming for a better user experience
      let fullResponse = '';
      
      for await (const chunk of generateStream(
        input,
        systemPrompt ? [{ role: 'system', content: systemPrompt }] : []
      )) {
        fullResponse += chunk;
        
        // Update the assistant's message with the latest chunk
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? { ...msg, content: fullResponse }
              : msg
          )
        );
      }
    } catch (err) {
      console.error('Error generating response:', err);
      
      // Update the assistant's message with the error
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMessageId
            ? {
                ...msg,
                content: 'Sorry, I encountered an error. Please try again.',
                isError: true,
              }
            : msg
        )
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const renderStatus = () => {
    if (isServiceAvailable === false) {
      return (
        <div className="flex items-center text-yellow-600 text-sm p-2 bg-yellow-50 rounded-md">
          <AlertTriangle className="h-4 w-4 mr-2" />
          <span>AI assistant unavailable — the local Ollama service isn't running.</span>
        </div>
      );
    }

    if (isServiceAvailable === null && !isInitialized) {
      return (
        <div className="flex items-center text-blue-600 text-sm p-2 bg-blue-50 rounded-md">
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          <span>{isLoading ? 'Checking for a local AI service…' : 'Starting the assistant checks for a local AI service.'}</span>
        </div>
      );
    }

    if (!isModelAvailable) {
      return (
        <div className="flex items-center text-amber-600 text-sm p-2 bg-amber-50 rounded-md">
          <AlertCircle className="h-4 w-4 mr-2" />
          <span>
            Model not found. 
            <button 
              onClick={() => pullModel(model)}
              className="text-amber-700 hover:underline font-medium ml-1"
              disabled={isGenerating}
            >
              Download {model} now
            </button>
          </span>
        </div>
      );
    }

    if (isInitialized) {
      return (
        <div className="flex items-center text-green-600 text-sm p-2 bg-green-50 rounded-md">
          <CheckCircle className="h-4 w-4 mr-2" />
          <span>AI Assistant is ready</span>
        </div>
      );
    }

    return (
      <div className="flex items-center text-blue-600 text-sm p-2 bg-blue-50 rounded-md">
        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        <span>Initializing AI Assistant...</span>
      </div>
    );
  };

  return (
    <div className={cn('flex flex-col h-full', className)}>
      {!isExpanded ? (
        <Button
          variant="outline"
          size="sm"
          className="self-end flex items-center gap-2"
          onClick={() => {
            setIsExpanded(true);
            // First open is the opt-in moment that initializes the
            // local service — nothing probes Ollama before this.
            if (!isInitialized && !isLoading) initialize();
          }}
          disabled={disabled}
        >
          <Bot className="h-4 w-4" />
          <span>AI Assistant</span>
        </Button>
      ) : (
        <div className="flex flex-col border rounded-lg overflow-hidden bg-white shadow-sm h-[400px] w-full max-w-2xl">
          <div className="flex items-center justify-between p-3 border-b">
            <div className="flex items-center">
              <Bot className="h-5 w-5 mr-2 text-primary" />
              <h3 className="font-medium">AI Proposal Assistant</h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsExpanded(false)}
              className="h-8 w-8 p-0"
            >
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-center p-8">
                <Bot className="h-12 w-12 mb-4 text-muted-foreground/30" />
                <h3 className="text-lg font-medium mb-2">How can I help with your proposal?</h3>
                <p className="text-sm max-w-md">
                  Ask me to help write, improve, or refine your proposal. I can suggest content,
                  check for clarity, or help with structure.
                </p>
              </div>
            ) : (
              messages.map((message, index) => (
                <div
                  key={index}
                  className={cn(
                    'flex',
                    message.role === 'user' ? 'justify-end' : 'justify-start'
                  )}
                >
                  <div
                    className={cn(
                      'rounded-lg px-4 py-2 max-w-[80%]',
                      message.role === 'user'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted'
                    )}
                  >
                    <div className="whitespace-pre-wrap">{message.content}</div>
                    <div
                      className={cn(
                        'text-xs mt-1',
                        message.role === 'user' ? 'text-primary-foreground/70' : 'text-muted-foreground'
                      )}
                    >
                      {message.timestamp.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="p-3 border-t">
            {renderStatus()}
            <form onSubmit={handleSubmit} className="mt-2 flex gap-2">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                className="flex-1 min-h-[40px] resize-none"
                disabled={!isInitialized || isGenerating || disabled}
                rows={1}
              />
              <Button
                type="submit"
                size="icon"
                disabled={!input.trim() || isGenerating || !isInitialized || disabled}
              >
                {isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="sr-only">Send</span>
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AIAssistant;

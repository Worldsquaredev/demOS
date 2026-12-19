import { DEFAULT_MODEL, DEFAULT_SYSTEM_PROMPT, DEFAULT_TEMPERATURE, MAX_TOKENS } from './config';

type Message = {
  role: 'user' | 'assistant' | 'system';
  content: string;
};

type OllamaResponse = {
  model: string;
  created_at: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean;
};

export class OllamaService {
  private baseUrl: string;
  private model: string;
  private temperature: number;
  private maxTokens: number;
  private systemPrompt: string;
  private isInitialized: boolean = false;

  constructor(options: {
    baseUrl?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
    systemPrompt?: string;
  } = {}) {
    this.baseUrl = options.baseUrl || 'http://localhost:11434';
    this.model = options.model || DEFAULT_MODEL;
    this.temperature = options.temperature ?? DEFAULT_TEMPERATURE;
    this.maxTokens = options.maxTokens ?? MAX_TOKENS;
    this.systemPrompt = options.systemPrompt || DEFAULT_SYSTEM_PROMPT;
  }

  /**
   * Check if the Ollama service is available
   */
  async checkServiceStatus(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      return response.ok;
    } catch (error) {
      console.error('Error checking Ollama service status:', error);
      return false;
    }
  }

  /**
   * Check if the specified model is available
   */
  async checkModelAvailability(model: string = this.model): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      const data = await response.json();
      return data.models.some((m: any) => m.name.startsWith(model));
    } catch (error) {
      console.error('Error checking model availability:', error);
      return false;
    }
  }

  /**
   * Pull a model from the Ollama library
   */
  async pullModel(model: string): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/pull`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: model,
          stream: false,
        }),
      });
      return response.ok;
    } catch (error) {
      console.error('Error pulling model:', error);
      return false;
    }
  }

  /**
   * Initialize the service by checking for the model and pulling it if necessary
   */
  async initialize(): Promise<boolean> {
    if (this.isInitialized) return true;

    const isServiceAvailable = await this.checkServiceStatus();
    if (!isServiceAvailable) {
      console.error('Ollama service is not available. Please make sure Ollama is running.');
      return false;
    }

    const isModelAvailable = await this.checkModelAvailability();
    if (!isModelAvailable) {
      console.log(`Model ${this.model} not found. Attempting to pull...`);
      const success = await this.pullModel(this.model);
      if (!success) {
        console.error(`Failed to pull model ${this.model}`);
        return false;
      }
    }

    this.isInitialized = true;
    return true;
  }

  /**
   * Generate a response using the Ollama API
   */
  async generate(
    prompt: string,
    context: Message[] = [],
    options: {
      model?: string;
      temperature?: number;
      maxTokens?: number;
      systemPrompt?: string;
    } = {}
  ): Promise<string> {
    const {
      model = this.model,
      temperature = this.temperature,
      maxTokens = this.maxTokens,
      systemPrompt = this.systemPrompt,
    } = options;

    const messages: Message[] = [
      { role: 'system', content: systemPrompt },
      ...context,
      { role: 'user', content: prompt },
    ];

    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          options: {
            temperature,
            num_predict: maxTokens,
          },
          stream: false,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data: OllamaResponse = await response.json();
      return data.message?.content || 'No response from the model.';
    } catch (error) {
      console.error('Error generating response:', error);
      throw new Error('Failed to generate response. Please try again later.');
    }
  }

  /**
   * Generate a response with streaming support
   */
  async *generateStream(
    prompt: string,
    context: Message[] = [],
    options: {
      model?: string;
      temperature?: number;
      maxTokens?: number;
      systemPrompt?: string;
    } = {}
  ): AsyncGenerator<string> {
    const {
      model = this.model,
      temperature = this.temperature,
      maxTokens = this.maxTokens,
      systemPrompt = this.systemPrompt,
    } = options;

    const messages: Message[] = [
      { role: 'system', content: systemPrompt },
      ...context,
      { role: 'user', content: prompt },
    ];

    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          options: {
            temperature,
            num_predict: maxTokens,
          },
          stream: true,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      if (!response.body) {
        throw new Error('No response body');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let done = false;

      while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;

        if (value) {
          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n').filter((line) => line.trim() !== '');

          for (const line of lines) {
            try {
              if (line.startsWith('data: ')) {
                const data = JSON.parse(line.slice(6));
                if (data.message?.content) {
                  yield data.message.content;
                }
              }
            } catch (e) {
              console.error('Error parsing chunk:', e);
            }
          }
        }
      }
    } catch (error) {
      console.error('Error in generateStream:', error);
      throw new Error('Failed to generate streaming response.');
    }
  }
}

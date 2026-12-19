// Default model to use for the proposal assistant
export const DEFAULT_MODEL = 'mistral';

// Available models that can be used
export const AVAILABLE_MODELS = [
  { id: 'mistral', name: 'Mistral 7B', size: '4.1GB' },
  { id: 'phi', name: 'Phi-2', size: '2.3GB' },
];

// Default system prompt for the proposal assistant
export const DEFAULT_SYSTEM_PROMPT = `You are a helpful assistant specialized in writing and improving proposals and initiatives. 
Your goal is to help users create clear, compelling, and effective proposals that are likely to be approved.

When helping with proposals, consider:
1. Clear problem statement and objectives
2. Well-defined scope and deliverables
3. Realistic timeline and milestones
4. Appropriate tone and language for the target audience
5. Compliance with any relevant guidelines or requirements

Provide concise, actionable suggestions and explanations.`;

// Default temperature setting for the model (0.0 to 1.0)
export const DEFAULT_TEMPERATURE = 0.7;

// Maximum number of tokens to generate
export const MAX_TOKENS = 1000;

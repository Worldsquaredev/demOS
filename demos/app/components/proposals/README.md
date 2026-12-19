# AI-Powered Proposal Editor

A rich text editor with AI assistance for creating and editing proposals. The editor includes:

- Section-based editing
- AI-powered content generation and improvement
- Real-time collaboration support
- Local LLM integration via Ollama

## Features

- **Rich Text Editing**: Write and format your proposal with a clean, intuitive interface
- **AI Assistance**: Get help writing, improving, and expanding your content
- **Section Management**: Organize your proposal into collapsible sections
- **Local LLM Support**: Run AI models locally for privacy and offline use
- **Responsive Design**: Works on desktop and tablet devices

## Setup

1. **Install Ollama**
   
   First, install [Ollama](https://ollama.ai/) on your system. Ollama allows you to run large language models locally.

   ```bash
   # On macOS/Linux
   curl -fsSL https://ollama.ai/install.sh | sh
   
   # On Windows (using Winget)
   winget install ollama
   ```

2. **Download a Model**

   Download a model to use with Ollama. We recommend starting with Mistral 7B:

   ```bash
   ollama pull mistral
   ```

   Other models you can try:
   - `phi` - Smaller, faster model
   - `llama2` - Larger, more capable model

3. **Start the Ollama Server**

   Make sure the Ollama server is running:

   ```bash
   ollama serve
   ```

   The server will run on `http://localhost:11434` by default.

## Usage

### Basic Usage

```tsx
'use client';

import { AIAssistantProvider } from '@/components/ai/ai-assistant-provider';
import { ProposalEditor } from '@/components/proposals/proposal-editor';

function NewProposalPage() {
  const handleSave = async (sections) => {
    // Save the proposal to your database
    console.log('Saving proposal:', sections);
  };

  return (
    <AIAssistantProvider>
      <ProposalEditor onSave={handleSave} />
    </AIAssistantProvider>
  );
}
```

### Customizing the Editor

You can customize the editor by passing different props:

```tsx
<ProposalEditor
  initialSections={[
    { id: 'intro', title: 'Introduction', content: '', isExpanded: true },
    { id: 'body', title: 'Main Content', content: '', isExpanded: true },
  ]}
  onSave={handleSave}
  className="my-custom-class"
/>
```

### Using the AI Assistant

The AI Assistant panel can be toggled with the button in the top-right corner. You can use it to:

1. Generate new content based on a prompt
2. Improve existing content
3. Fix grammar and spelling
4. Expand on ideas
5. Get suggestions for better structure

## API Reference

### `ProposalEditor` Props

| Prop | Type | Description |
|------|------|-------------|
| `initialSections` | `Array<{id: string, title: string, content: string, isExpanded?: boolean}>` | Initial sections to display in the editor |
| `onSave` | `(sections: Array<{title: string, content: string}>) => Promise<void> | void` | Callback when the user saves the proposal |
| `className` | `string` | Additional CSS class names |

### Hooks

#### `useProposalEditor`

A custom hook that provides all the state and actions for the proposal editor.

```typescript
const {
  // State
  sections,
  activeSectionId,
  activeSection,
  isAIExpanded,
  isAILoading,
  
  // Actions
  addSection,
  removeSection,
  updateSection,
  toggleSection,
  moveSection,
  generateSection,
  improveContent,
  toggleAI,
  generateTitle,
} = useProposalEditor(initialSections);
```

## Local Development

1. Start the Next.js development server:

   ```bash
   npm run dev
   ```

2. In a separate terminal, start the Ollama server:

   ```bash
   ollama serve
   ```

3. Open [http://localhost:3000/proposals/new](http://localhost:3000/proposals/new) to view the proposal editor.

## Troubleshooting

### Ollama is not running

If you see an error that Ollama is not available:

1. Make sure Ollama is installed and running
2. Check that the Ollama server is accessible at `http://localhost:11434`
3. Try restarting the Ollama service:

   ```bash
   # On macOS/Linux
   sudo systemctl restart ollama
   
   # On Windows
   net stop ollama
   net start ollama
   ```

### Model not found

If you see an error that the model is not found:

1. Make sure you've pulled the model:

   ```bash
   ollama pull mistral
   ```

2. Check available models:

   ```bash
   ollama list
   ```

## License

MIT

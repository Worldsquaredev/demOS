// Using crypto.randomUUID() which is available in modern browsers and Node.js

type ProposalTemplate = {
  id: string;
  name: string;
  description: string;
  icon: string;
  sections: Array<{
    id: string;
    title: string;
    content: string;
    isExpanded: boolean;
  }>;
  tags: string[];
};

export const PROPOSAL_TEMPLATES: ProposalTemplate[] = [
  {
    id: 'business-proposal',
    name: 'Business Proposal',
    description: 'A comprehensive business proposal template for new ventures, partnerships, or projects.',
    icon: '💼',
    tags: ['business', 'startup', 'partnership'],
    sections: [
      {
        id: 'executive-summary',
        title: 'Executive Summary',
        content: 'Provide a brief overview of your business proposal, highlighting the key points and value proposition.',
        isExpanded: true,
      },
      {
        id: 'problem-statement',
        title: 'Problem Statement',
        content: 'Describe the problem or opportunity your proposal addresses.',
        isExpanded: true,
      },
      {
        id: 'solution',
        title: 'Proposed Solution',
        content: 'Detail your proposed solution and how it addresses the problem.',
        isExpanded: true,
      },
      {
        id: 'market-analysis',
        title: 'Market Analysis',
        content: 'Provide an analysis of the target market and competitive landscape.',
        isExpanded: false,
      },
      {
        id: 'implementation-plan',
        title: 'Implementation Plan',
        content: 'Outline the steps and timeline for implementing your solution.',
        isExpanded: false,
      },
      {
        id: 'budget',
        title: 'Budget',
        content: 'Provide a detailed budget for the proposed solution.',
        isExpanded: false,
      },
      {
        id: 'conclusion',
        title: 'Conclusion',
        content: 'Summarize the key points and next steps.',
        isExpanded: false,
      },
    ],
  },
  {
    id: 'research-proposal',
    name: 'Research Proposal',
    description: 'A structured template for academic or scientific research proposals.',
    icon: '🔬',
    tags: ['academic', 'research', 'science'],
    sections: [
      {
        id: 'title-page',
        title: 'Title Page',
        content: 'Research Title\n\nResearcher(s) Name(s)\nInstitution\nDate',
        isExpanded: true,
      },
      {
        id: 'abstract',
        title: 'Abstract',
        content: 'Provide a concise summary of your research proposal (150-250 words).',
        isExpanded: true,
      },
      {
        id: 'introduction',
        title: 'Introduction',
        content: 'Introduce the research topic, background, and significance of the study.',
        isExpanded: true,
      },
      {
        id: 'literature-review',
        title: 'Literature Review',
        content: 'Summarize existing research and how your work builds upon it.',
        isExpanded: false,
      },
      {
        id: 'methodology',
        title: 'Research Methodology',
        content: 'Describe your research design, methods, and analysis techniques.',
        isExpanded: false,
      },
      {
        id: 'expected-outcomes',
        title: 'Expected Outcomes',
        content: 'Detail the anticipated results and their implications.',
        isExpanded: false,
      },
      {
        id: 'timeline',
        title: 'Research Timeline',
        content: 'Provide a schedule for completing the research.',
        isExpanded: false,
      },
      {
        id: 'references',
        title: 'References',
        content: 'List all cited works in the appropriate citation style.',
        isExpanded: false,
      },
    ],
  },
  {
    id: 'project-proposal',
    name: 'Project Proposal',
    description: 'A template for proposing new projects within an organization.',
    icon: '📋',
    tags: ['project', 'management', 'planning'],
    sections: [
      {
        id: 'project-overview',
        title: 'Project Overview',
        content: 'Provide a high-level description of the project and its objectives.',
        isExpanded: true,
      },
      {
        id: 'objectives',
        title: 'Project Objectives',
        content: 'List the specific goals and outcomes the project aims to achieve.',
        isExpanded: true,
      },
      {
        id: 'scope',
        title: 'Project Scope',
        content: 'Define what is included in and out of scope for the project.',
        isExpanded: false,
      },
      {
        id: 'deliverables',
        title: 'Key Deliverables',
        content: 'List the tangible outputs the project will produce.',
        isExpanded: false,
      },
      {
        id: 'timeline',
        title: 'Project Timeline',
        content: 'Provide a schedule of major milestones and deadlines.',
        isExpanded: false,
      },
      {
        id: 'resources',
        title: 'Required Resources',
        content: 'Detail the personnel, budget, and materials needed.',
        isExpanded: false,
      },
      {
        id: 'risks',
        title: 'Risk Assessment',
        content: 'Identify potential risks and mitigation strategies.',
        isExpanded: false,
      },
    ],
  },
  {
    id: 'grant-proposal',
    name: 'Grant Proposal',
    description: 'A template for writing grant applications to secure funding.',
    icon: '💰',
    tags: ['funding', 'grant', 'nonprofit'],
    sections: [
      {
        id: 'cover-letter',
        title: 'Cover Letter',
        content: 'Address the grant-making organization and introduce your proposal.',
        isExpanded: true,
      },
      {
        id: 'executive-summary',
        title: 'Executive Summary',
        content: 'Provide a brief overview of your organization and funding request.',
        isExpanded: true,
      },
      {
        id: 'needs-statement',
        title: 'Statement of Need',
        content: 'Explain the problem your project addresses and why it matters.',
        isExpanded: true,
      },
      {
        id: 'project-description',
        title: 'Project Description',
        content: 'Detail your project goals, activities, and expected outcomes.',
        isExpanded: false,
      },
      {
        id: 'evaluation',
        title: 'Evaluation Plan',
        content: 'Describe how you will measure the success of your project.',
        isExpanded: false,
      },
      {
        id: 'budget',
        title: 'Budget',
        content: 'Provide a detailed budget for the requested funding.',
        isExpanded: false,
      },
      {
        id: 'organization',
        title: 'Organization Information',
        content: 'Provide background on your organization and its qualifications.',
        isExpanded: false,
      },
      {
        id: 'conclusion',
        title: 'Conclusion',
        content: 'Summarize and make a final appeal for funding.',
        isExpanded: false,
      },
    ],
  },
  {
    id: 'product-proposal',
    name: 'Product Proposal',
    description: 'A template for proposing new product ideas or features.',
    icon: '📱',
    tags: ['product', 'features', 'development'],
    sections: [
      {
        id: 'product-overview',
        title: 'Product Overview',
        content: 'Provide a high-level description of the product or feature.',
        isExpanded: true,
      },
      {
        id: 'problem',
        title: 'Problem Statement',
        content: 'Describe the customer pain points this product addresses.',
        isExpanded: true,
      },
      {
        id: 'solution',
        title: 'Proposed Solution',
        content: 'Explain how your product solves the identified problems.',
        isExpanded: true,
      },
      {
        id: 'target-audience',
        title: 'Target Audience',
        content: 'Define the primary users or customers for this product.',
        isExpanded: false,
      },
      {
        id: 'features',
        title: 'Key Features',
        content: 'List and describe the main features of the product.',
        isExpanded: false,
      },
      {
        id: 'roadmap',
        title: 'Development Roadmap',
        content: 'Outline the planned development phases and timeline.',
        isExpanded: false,
      },
      {
        id: 'budget',
        title: 'Budget & Resources',
        content: 'Detail the estimated costs and resources required.',
        isExpanded: false,
      },
      {
        id: 'success-metrics',
        title: 'Success Metrics',
        content: 'Define how you will measure the success of the product.',
        isExpanded: false,
      },
    ],
  },
];

/**
 * Get a template by ID
 */
export function getTemplateById(id: string): ProposalTemplate | undefined {
  return PROPOSAL_TEMPLATES.find((template) => template.id === id);
}

/**
 * Get all templates, optionally filtered by tag
 */
export function getTemplates(tag?: string): ProposalTemplate[] {
  if (!tag) return PROPOSAL_TEMPLATES;
  return PROPOSAL_TEMPLATES.filter((template) =>
    template.tags.includes(tag.toLowerCase())
  );
}

/**
 * Create a new proposal from a template
 */
export function createProposalFromTemplate(templateId: string) {
  const template = getTemplateById(templateId);
  if (!template) return null;

  // Deep clone the template sections to avoid reference issues
  const sections = template.sections.map((section) => ({
    ...section,
    id: `section-${crypto.randomUUID()}`,
  }));

  return {
    title: `New ${template.name}`,
    sections,
  };
}

export type { ProposalTemplate };

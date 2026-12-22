/** Proposal templates: one shared library for both apps (lib/core/proposals/templates.ts). */
import { PROPOSAL_TEMPLATES, templateById, type ProposalTemplate } from '../../../lib/core/proposals/templates';

export { PROPOSAL_TEMPLATES };
export type { ProposalTemplate };
export function getTemplateById(id: string): ProposalTemplate | undefined { return templateById(id); }
export function getTemplates(): ProposalTemplate[] { return PROPOSAL_TEMPLATES; }

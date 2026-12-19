import fs from 'fs';
import path from 'path';

// Simple logger interface for shared package
interface ILogger {
  debug(message: string, context?: any): void;
  info(message: string, context?: any): void;
  warn(message: string, context?: any): void;
  error(message: string, context?: any): void;
}

// Simple console logger implementation
class SimpleLogger implements ILogger {
  debug(message: string, context?: any): void {
    console.debug(`[DEBUG] ${message}`, context || '');
  }
  
  info(message: string, context?: any): void {
    console.info(`[INFO] ${message}`, context || '');
  }
  
  warn(message: string, context?: any): void {
    console.warn(`[WARN] ${message}`, context || '');
  }
  
  error(message: string, context?: any): void {
    console.error(`[ERROR] ${message}`, context || '');
  }
  
  static getInstance(): SimpleLogger {
    return new SimpleLogger();
  }
}

interface AdrOptions {
  title: string;
  status: 'proposed' | 'accepted' | 'deprecated' | 'superseded' | 'rejected';
  deciders: string[];
  date: string;
  context: string;
  decision: string;
  consequences: string;
  supersededBy?: string;
  relatedAdrs?: string[];
  tags?: string[];
}

export class AdrGenerator {
  private static instance: AdrGenerator;
  private logger = SimpleLogger.getInstance();
  private adrDirectory: string;
  private nextId: number = 1;

  private constructor(adrDirectory: string = 'docs/adr') {
    this.adrDirectory = adrDirectory;
    this.ensureAdrDirectoryExists();
    this.calculateNextId();
  }

  public static getInstance(adrDirectory?: string): AdrGenerator {
    if (!AdrGenerator.instance) {
      AdrGenerator.instance = new AdrGenerator(adrDirectory);
    }
    return AdrGenerator.instance;
  }

  /**
   * Generate a new ADR file
   */
  public async generateAdr(options: Partial<AdrOptions> = {}): Promise<string> {
    const now = new Date();
    const defaultOptions: AdrOptions = {
      title: 'Record architecture decisions',
      status: 'proposed',
      deciders: [],
      date: now.toISOString().split('T')[0], // YYYY-MM-DD format
      context: 'We need to record the architectural decisions made on this project.',
      decision: 'We will use Architecture Decision Records, as described by Michael Nygard in this article: http://thinkrelevance.com/blog/2011/11/15/documenting-architecture-decisions',
      consequences: 'See ADR-0001 for details.',
      tags: [],
    };

    const mergedOptions: AdrOptions = { ...defaultOptions, ...options };
    
    // Ensure title is kebab-case and safe for filenames
    const safeTitle = mergedOptions.title
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');

    const filename = `${this.nextId.toString().padStart(4, '0')}-${safeTitle}.md`;
    const filePath = path.join(this.adrDirectory, filename);
    
    // Generate the ADR content
    const content = this.generateAdrContent(mergedOptions);
    
    try {
      // Write the file
      await fs.promises.writeFile(filePath, content, 'utf8');
      this.logger.info(`Created ADR: ${filename}`);
      
      // Update the README with a link to the new ADR
      await this.updateAdrReadme();
      
      // Increment the ID for the next ADR
      this.nextId++;
      
      return filePath;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to create ADR: ${errorMessage}`, { error });
      throw error;
    }
  }

  /**
   * Generate the content for an ADR file
   */
  private generateAdrContent(options: AdrOptions): string {
    const statusBadge = this.getStatusBadge(options.status);
    const tagsSection = options.tags?.length ? `\n**Tags:** ${options.tags.join(', ')}` : '';
    const relatedAdrsSection = options.relatedAdrs?.length 
      ? `\n\n## Related ADRs\n\n${options.relatedAdrs.map(adr => `- ${adr}`).join('\n')}` 
      : '';
    
    const supersededBySection = options.supersededBy
      ? `\n\n## Superseded By\n\nThis ADR has been superseded by [${options.supersededBy}](${options.supersededBy})`
      : '';

    return `# ${this.nextId.toString().padStart(4, '0')}. ${options.title} ${statusBadge}${tagsSection}

## Status

**Date:** ${options.date}  
**Status:** ${this.formatStatus(options.status)}  
**Deciders:** ${options.deciders.join(', ') || 'TBD'}

## Context

${options.context}

## Decision

${options.decision}

## Consequences

${options.consequences}${relatedAdrsSection}${supersededBySection}
`;
  }

  /**
   * Update the ADR README with a list of all ADRs
   */
  private async updateAdrReadme(): Promise<void> {
    try {
      const readmePath = path.join(this.adrDirectory, 'README.md');
      let content = `# Architecture Decision Records (ADRs)

This directory contains Architecture Decision Records (ADRs) for the DEMOS project.

## What is an ADR?

An Architecture Decision Record (ADR) is a document that captures an important architectural decision made along with its context and consequences.

## ADR Statuses

- **Proposed**: The decision is under consideration
- **Accepted**: The decision has been accepted and is being implemented
- **Deprecated**: The decision is no longer recommended
- **Superseded**: The decision has been replaced by another ADR
- **Rejected**: The decision was not accepted

## List of ADRs

`;

      // Read all ADR files
      const files = await fs.promises.readdir(this.adrDirectory);
      const adrFiles = files
        .filter(file => file.endsWith('.md') && file !== 'README.md' && /^\d{4}-.+\.md$/.test(file))
        .sort();

      // Add links to all ADRs
      for (const file of adrFiles) {
        const fileContent = await fs.promises.readFile(path.join(this.adrDirectory, file), 'utf8');
        const titleMatch = fileContent.match(/^# \d+\. (.+?)(\s+\{\:?\s*\w+\s*\})?\s*$/m);
        const title = titleMatch ? titleMatch[1].trim() : file;
        const statusMatch = fileContent.match(/\*\*Status:\*\*\s+([^\n]+)/i);
        const status = statusMatch ? statusMatch[1].trim() : 'Unknown';
        
        content += `- [${file.replace('.md', '')}](${file}) - ${title} (${status})\n`;
      }

      // Write the README
      await fs.promises.writeFile(readmePath, content, 'utf8');
      this.logger.debug('Updated ADR README');
    } catch (error) {
      this.logger.error('Failed to update ADR README', { error });
      // Don't throw, as this is a non-critical operation
    }
  }

  /**
   * Ensure the ADR directory exists
   */
  private ensureAdrDirectoryExists(): void {
    try {
      if (!fs.existsSync(this.adrDirectory)) {
        fs.mkdirSync(this.adrDirectory, { recursive: true });
        this.logger.info(`Created ADR directory: ${this.adrDirectory}`);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to create ADR directory: ${errorMessage}`, { error });
      throw error;
    }
  }

  /**
   * Calculate the next ADR ID by scanning existing files
   */
  private calculateNextId(): void {
    try {
      if (!fs.existsSync(this.adrDirectory)) {
        this.nextId = 1;
        return;
      }

      const files = fs.readdirSync(this.adrDirectory);
      const ids = files
        .filter(file => file.endsWith('.md') && file !== 'README.md')
        .map(file => {
          const match = file.match(/^(\d+)-/);
          return match ? parseInt(match[1], 10) : 0;
        });

      this.nextId = ids.length > 0 ? Math.max(...ids) + 1 : 1;
    } catch (error) {
      this.logger.error('Failed to calculate next ADR ID', { error });
      this.nextId = 1; // Fallback to 1 if there's an error
    }
  }

  /**
   * Get a status badge for the ADR
   */
  private getStatusBadge(status: string): string {
    const badges: Record<string, string> = {
      proposed: '![Proposed](https://img.shields.io/badge/status-proposed-yellow)',
      accepted: '![Accepted](https://img.shields.io/badge/status-accepted-brightgreen)',
      deprecated: '![Deprecated](https://img.shields.io/badge/status-deprecated-red)',
      superseded: '![Superseded](https://img.shields.io/badge/status-superseded-blue)',
      rejected: '![Rejected](https://img.shields.io/badge/status-rejected-red)',
    };

    return badges[status.toLowerCase()] || '';
  }

  /**
   * Format status for display
   */
  private formatStatus(status: string): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

export const adrGenerator = AdrGenerator.getInstance();

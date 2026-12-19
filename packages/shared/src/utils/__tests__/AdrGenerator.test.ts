import { AdrGenerator, adrGenerator } from '../AdrGenerator';
import fs from 'fs';
import path from 'path';

// No need to mock Logger since AdrGenerator now uses SimpleLogger internally

// Mock fs module
jest.mock('fs');
const mockFs = fs as jest.Mocked<typeof fs>;
const mockFsPromises = {
  writeFile: jest.fn().mockResolvedValue(undefined),
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockResolvedValue(''),
};

// Mock the fs.promises API
Object.defineProperty(mockFs, 'promises', {
  value: mockFsPromises,
  configurable: true,
});

describe('AdrGenerator', () => {
  let generator: AdrGenerator;
  const testDir = path.join(process.cwd(), 'test-adrs');
  
  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();
    
    // Mock fs.existsSync to return false by default
    mockFs.existsSync = jest.fn().mockReturnValue(false);
    
    // Reset singleton and create instance using getInstance
    (AdrGenerator as any).instance = undefined;
    generator = AdrGenerator.getInstance(testDir);
  });
  
  afterEach(async () => {
    // Clean up any created files - but since we're mocking fs, no actual cleanup needed
    // The real fs operations are mocked, so no actual files are created
  });
  
  it('should create a singleton instance', () => {
    const instance1 = AdrGenerator.getInstance();
    const instance2 = AdrGenerator.getInstance();
    expect(instance1).toBe(instance2);
  });
  
  it('should create the ADR directory if it does not exist', async () => {
    // Reset mocks and set up for this specific test
    jest.clearAllMocks();
    mockFs.existsSync = jest.fn().mockReturnValue(false);
    mockFs.mkdirSync = jest.fn();
    
    // Reset singleton and create new instance to trigger directory creation
    (AdrGenerator as any).instance = undefined;
    const testGenerator = AdrGenerator.getInstance(testDir);
    
    expect(mockFs.mkdirSync).toHaveBeenCalledWith(testDir, { recursive: true });
  });
  
  it('should calculate the next available ID', async () => {
    // Reset mocks and set up synchronous readdir (which AdrGenerator actually uses)
    jest.clearAllMocks();
    mockFs.existsSync = jest.fn().mockReturnValue(true); // Directory exists
    mockFs.readdirSync = jest.fn().mockReturnValue([
      '0001-first-decision.md',
      '0002-another-decision.md',
      'README.md',
      'some-other-file.txt',
    ]);
    
    // Create a new generator to trigger the ID calculation
    (AdrGenerator as any).instance = undefined;
    const gen = AdrGenerator.getInstance(testDir);
    
    // @ts-ignore - Accessing private property for testing
    expect(gen.nextId).toBe(3);
  });
  
  it('should generate a new ADR file with default content', async () => {
    // Mock file system operations
    mockFsPromises.writeFile = jest.fn().mockResolvedValue(undefined);
    mockFsPromises.readdir = jest.fn().mockResolvedValue([]);
    
    const options = {
      title: 'Test Decision',
      deciders: ['Alice', 'Bob'],
      context: 'Test context',
      decision: 'Test decision',
      consequences: 'Test consequences',
    };
    
    const filePath = await generator.generateAdr(options);
    
    // Verify the file was created with the expected path
    expect(filePath).toContain('0001-test-decision.md');
    
    // Verify the file content
    const expectedContent = expect.stringContaining('# 0001. Test Decision');
    expect(mockFsPromises.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('0001-test-decision.md'),
      expectedContent,
      'utf8'
    );
    
    // Verify the README was updated
    expect(mockFsPromises.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('README.md'),
      expect.any(String),
      'utf8'
    );
  });
  
  it('should handle different statuses correctly', async () => {
    mockFsPromises.writeFile = jest.fn().mockResolvedValue(undefined);
    mockFsPromises.readdir = jest.fn().mockResolvedValue([]);
    
    const options = {
      title: 'Status Test',
      status: 'accepted' as const,
      deciders: ['Team'],
      context: 'Test',
      decision: 'Test',
      consequences: 'Test',
    };
    
    await generator.generateAdr(options);
    
    const content = mockFsPromises.writeFile.mock.calls[0][1] as string;
    expect(content).toContain('**Status:** Accepted');
    expect(content).toContain('![Accepted]');
  });
  
  it('should handle tags and related ADRs', async () => {
    mockFsPromises.writeFile = jest.fn().mockResolvedValue(undefined);
    mockFsPromises.readdir = jest.fn().mockResolvedValue([]);
    
    const options = {
      title: 'Related Test',
      deciders: ['Team'],
      context: 'Test',
      decision: 'Test',
      consequences: 'Test',
      tags: ['backend', 'api'],
      relatedAdrs: ['0001-some-decision.md'],
    };
    
    await generator.generateAdr(options);
    
    const content = mockFsPromises.writeFile.mock.calls[0][1] as string;
    expect(content).toContain('**Tags:** backend, api');
    expect(content).toContain('## Related ADRs');
    expect(content).toContain('- 0001-some-decision.md');
  });
  
  it('should handle superseded ADRs', async () => {
    mockFsPromises.writeFile = jest.fn().mockResolvedValue(undefined);
    mockFsPromises.readdir = jest.fn().mockResolvedValue([]);
    
    const options = {
      title: 'Superseded Test',
      deciders: ['Team'],
      context: 'Test',
      decision: 'Test',
      consequences: 'Test',
      status: 'superseded' as const,
      supersededBy: '0002-new-decision.md',
    };
    
    await generator.generateAdr(options);
    
    const content = mockFsPromises.writeFile.mock.calls[0][1] as string;
    expect(content).toContain('## Superseded By');
    expect(content).toContain('0002-new-decision.md');
  });
  
  it('should handle file system errors gracefully', async () => {
    const error = new Error('File system error');
    mockFsPromises.writeFile = jest.fn().mockRejectedValue(error);
    
    await expect(
      generator.generateAdr({
        title: 'Error Test',
        deciders: ['Team'],
        context: 'Test',
        decision: 'Test',
        consequences: 'Test',
      })
    ).rejects.toThrow('File system error');
  });
  
  it('should update the README with ADR list', async () => {
    // Mock readdir to return some ADR files
    mockFsPromises.readdir = jest.fn().mockResolvedValue([
      '0001-first-decision.md',
      '0002-another-decision.md',
      'README.md',
    ]);
    
    // Mock readFile to return content with ADR titles
    mockFsPromises.readFile = jest.fn().mockImplementation((filePath: string) => {
      if (filePath.endsWith('0001-first-decision.md')) {
        return Promise.resolve('# 0001. First Decision\n\n## Status\n\n**Status:** Accepted');
      } else if (filePath.endsWith('0002-another-decision.md')) {
        return Promise.resolve('# 0002. Another Decision\n\n## Status\n\n**Status:** Proposed');
      }
      return Promise.resolve('');
    });
    
    mockFsPromises.writeFile = jest.fn().mockResolvedValue(undefined);
    
    // Trigger README update
    await (generator as any).updateAdrReadme();
    
    // Verify the README was updated with the correct content
    expect(mockFsPromises.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('README.md'),
      expect.stringContaining('## List of ADRs'),
      'utf8'
    );
    
    const readmeContent = mockFsPromises.writeFile.mock.calls[0][1] as string;
    expect(readmeContent).toContain('- [0001-first-decision](0001-first-decision.md) - First Decision (Accepted)');
    expect(readmeContent).toContain('- [0002-another-decision](0002-another-decision.md) - Another Decision (Proposed)');
  });
});

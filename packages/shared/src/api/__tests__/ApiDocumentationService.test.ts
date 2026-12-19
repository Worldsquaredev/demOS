import { apiDocumentationService, ApiDocumentationService } from '../ApiDocumentationService';

// Define minimal OpenAPI types for testing since openapi-types is not available
type OpenAPIDocument = {
  openapi: string;
  info: any;
  paths: any;
  components?: {
    schemas?: Record<string, any>;
  };
  tags?: Array<{ name: string; description?: string }>;
};

// No need to mock Logger since ApiDocumentationService should use SimpleLogger or no logger

describe('ApiDocumentationService', () => {
  let service: ApiDocumentationService;
  
  beforeEach(() => {
    // Reset singleton and create instance using getInstance
    (ApiDocumentationService as any).instance = undefined;
    service = ApiDocumentationService.getInstance();
    jest.clearAllTimers();
  });
  
  afterEach(async () => {
    // Clean up singleton and any pending operations
    (ApiDocumentationService as any).instance = undefined;
    jest.clearAllTimers();
    jest.clearAllMocks();
  });
  
  it('should initialize successfully', async () => {
    await service.initialize();
    expect(service).toBeDefined();
    
    // Should have added default schemas during initialization
    const doc = service.generateDocument();
    expect(doc.components?.schemas?.User).toBeDefined();
    expect(doc.components?.schemas?.Post).toBeDefined();
  });
  
  it('should add a new schema', () => {
    const testSchema: any = {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          format: 'uuid',
        },
        name: {
          type: 'string',
        },
      },
    };
    
    service.addSchema('TestSchema', testSchema);
    
    const doc = service.generateDocument();
    expect(doc.components?.schemas?.TestSchema).toEqual(testSchema);
  });
  
  it('should add a new path', () => {
    const path = '/test';
    const method = 'get';
    const pathSchema: any = {
      summary: 'Test endpoint',
      description: 'A test endpoint',
      responses: {
        '200': {
          description: 'Successful response',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/TestSchema',
              },
            },
          },
        },
      },
    };
    
    service.addPath(path, method, pathSchema);
    
    const doc = service.generateDocument();
    expect(doc.paths?.[path]?.[method]).toBeDefined();
    // Should have added default error responses
    expect(doc.paths?.[path]?.[method]?.responses?.['400']).toBeDefined();
    expect(doc.paths?.[path]?.[method]?.responses?.['401']).toBeDefined();
    expect(doc.paths?.[path]?.[method]?.responses?.['403']).toBeDefined();
    expect(doc.paths?.[path]?.[method]?.responses?.['404']).toBeDefined();
    expect(doc.paths?.[path]?.[method]?.responses?.['500']).toBeDefined();
  });
  
  it('should add a new tag', () => {
    const tagName = 'Test';
    const tagDescription = 'Test tag description';
    
    service.addTag(tagName, tagDescription);
    
    const doc = service.generateDocument();
    const tag = doc.tags?.find((t: any) => t.name === tagName);
    expect(tag).toBeDefined();
    expect(tag?.description).toBe(tagDescription);
  });
  
  it('should update an existing tag', () => {
    const tagName = 'Test';
    const initialDescription = 'Initial description';
    const updatedDescription = 'Updated description';
    
    // Add the tag
    service.addTag(tagName, initialDescription);
    
    // Update the tag
    service.addTag(tagName, updatedDescription);
    
    const doc = service.generateDocument();
    const tag = doc.tags?.find((t: any) => t.name === tagName);
    expect(tag).toBeDefined();
    expect(tag?.description).toBe(updatedDescription);
    // Should only have one instance of the tag
    expect(doc.tags?.filter((t: any) => t.name === tagName).length).toBe(1);
  });
  
  it('should generate valid JSON', () => {
    const json = service.generateJsonString(true);
    expect(() => JSON.parse(json)).not.toThrow();
    const parsed = JSON.parse(json);
    expect(parsed.openapi).toBe('3.0.3');
    expect(parsed.info.title).toBe('DEMOS API');
  });
  
  it('should generate HTML documentation', () => {
    const html = service.generateHtml();
    expect(html).toContain('<html>');
    expect(html).toContain('</html>');
    expect(html).toContain('redoc');
    expect(html).toContain('api-docs.json');
  });
  
  it('should handle YAML generation', async () => {
    // Mock js-yaml
    const mockDump = jest.fn().mockReturnValue('yaml: test');
    jest.mock('js-yaml', () => ({
      dump: mockDump,
    }));
    
    const yaml = await service.generateYaml();
    expect(yaml).toBe('yaml: test');
  });
  
  it('should handle YAML generation', async () => {
    // Test that YAML generation works correctly
    const yaml = await service.generateYaml();
    expect(yaml).toBeDefined();
    expect(typeof yaml).toBe('string');
    expect(yaml.length).toBeGreaterThan(0);
  });
  
  it('should handle initialization errors', async () => {
    // Force an error during initialization
    const originalAddSchema = service.addSchema.bind(service);
    service.addSchema = jest.fn().mockImplementation(() => {
      throw new Error('Test error');
    });
    
    await expect(service.initialize()).rejects.toThrow('Test error');
    
    // Restore original method
    service.addSchema = originalAddSchema;
  });
});

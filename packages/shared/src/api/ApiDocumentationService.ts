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

/**
 * Service for generating and managing OpenAPI/Swagger documentation
 */
export class ApiDocumentationService {
  private static instance: ApiDocumentationService;
  private document: any;
  private logger = SimpleLogger.getInstance();
  private initialized = false;

  private constructor() {
    // Initialize with basic document structure
    this.document = {
      openapi: '3.0.3',
      info: {
        title: 'DEMOS API',
        version: '1.0.0',
        description: 'API documentation for the DEMOS decentralized social platform',
        contact: {
          name: 'DEMOS Support',
          url: 'https://demos.example.com/support',
        },
        license: {
          name: 'MIT',
          url: 'https://opensource.org/licenses/MIT',
        },
      },
      servers: [
        {
          url: '/api/v1',
          description: 'API v1',
        },
      ],
      paths: {},
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description: 'JWT token for API authentication',
          },
          oauth2: {
            type: 'oauth2',
            flows: {
              implicit: {
                authorizationUrl: 'https://demos.example.com/oauth2/authorize',
                scopes: {
                  'read:profile': 'Read your profile information',
                  'write:profile': 'Update your profile information',
                  'read:posts': 'Read posts',
                  'write:posts': 'Create and update posts',
                },
              },
            },
          },
        },
        schemas: {
          Error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: {
                type: 'integer',
                format: 'int32',
              },
              message: {
                type: 'string',
              },
              details: {
                type: 'object',
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          UnauthorizedError: {
            description: 'Authentication information is missing or invalid',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Error',
                },
                example: {
                  code: 401,
                  message: 'Authentication required',
                },
              },
            },
          },
          ForbiddenError: {
            description: 'Insufficient permissions',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Error',
                },
                example: {
                  code: 403,
                  message: 'Insufficient permissions',
                },
              },
            },
          },
          NotFoundError: {
            description: 'The specified resource was not found',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Error',
                },
                example: {
                  code: 404,
                  message: 'Resource not found',
                },
              },
            },
          },
          ValidationError: {
            description: 'Validation error',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Error',
                },
                example: {
                  code: 400,
                  message: 'Validation failed',
                  details: {
                    field: 'email',
                    message: 'Invalid email format',
                  },
                },
              },
            },
          },
        },
      },
      security: [
        {
          bearerAuth: [],
        },
      ],
    };
  }

  /**
   * Get the singleton instance of the API documentation service
   */
  public static getInstance(): ApiDocumentationService {
    if (!ApiDocumentationService.instance) {
      ApiDocumentationService.instance = new ApiDocumentationService();
    }
    return ApiDocumentationService.instance;
  }

  /**
   * Initialize the API documentation service
   */
  public async initialize(): Promise<void> {
    if (this.initialized) {
      this.logger.info('API Documentation Service already initialized');
      return;
    }

    try {
      // Add common schemas
      this.addSchema('User', {
        type: 'object',
        required: ['id', 'username', 'email'],
        properties: {
          id: {
            type: 'string',
            format: 'uuid',
            description: 'Unique identifier for the user',
          },
          username: {
            type: 'string',
            description: 'User\'s display name',
          },
          email: {
            type: 'string',
            format: 'email',
            description: 'User\'s email address',
          },
          avatarUrl: {
            type: 'string',
            format: 'uri',
            description: 'URL to the user\'s avatar image',
            nullable: true,
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            description: 'When the user was created',
          },
          updatedAt: {
            type: 'string',
            format: 'date-time',
            description: 'When the user was last updated',
          },
        },
      });

      this.addSchema('Post', {
        type: 'object',
        required: ['id', 'title', 'content', 'authorId'],
        properties: {
          id: {
            type: 'string',
            format: 'uuid',
            description: 'Unique identifier for the post',
          },
          title: {
            type: 'string',
            description: 'Title of the post',
          },
          content: {
            type: 'string',
            description: 'Content of the post (Markdown supported)',
          },
          authorId: {
            type: 'string',
            format: 'uuid',
            description: 'ID of the user who created the post',
          },
          tags: {
            type: 'array',
            items: {
              type: 'string',
            },
            description: 'Tags for categorizing the post',
          },
          published: {
            type: 'boolean',
            description: 'Whether the post is published and visible to others',
            default: false,
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            description: 'When the post was created',
          },
          updatedAt: {
            type: 'string',
            format: 'date-time',
            description: 'When the post was last updated',
          },
        },
      });

      this.initialized = true;
      this.logger.info('API Documentation Service initialized');
    } catch (error) {
      this.logger.error('Failed to initialize API Documentation Service', { error });
      throw error;
    }
  }

  /**
   * Add a new schema to the OpenAPI document
   */
  public addSchema(name: string, schema: any): void {
    if (!this.document.components) {
      this.document.components = {};
    }
    if (!this.document.components.schemas) {
      this.document.components.schemas = {};
    }
    this.document.components.schemas[name] = schema;
  }

  /**
   * Add a new path to the OpenAPI document
   */
  public addPath(path: string, method: string, config: any): void {
    if (!this.document.paths) {
      this.document.paths = {};
    }
    if (!this.document.paths[path]) {
      this.document.paths[path] = {};
    }
    this.document.paths[path] = {
      ...this.document.paths[path],
      [method.toLowerCase()]: {
        ...config,
        responses: {
          '400': { $ref: '#/components/responses/ValidationError' },
          '401': { $ref: '#/components/responses/UnauthorizedError' },
          '403': { $ref: '#/components/responses/ForbiddenError' },
          '404': { $ref: '#/components/responses/NotFoundError' },
          '500': { $ref: '#/components/responses/Error' },
          ...config.responses,
        },
      },
    };
  }

  /**
   * Add a new tag to the OpenAPI document
   */
  public addTag(name: string, description?: string): void {
    if (!this.document.tags) {
      this.document.tags = [];
    }
    
    // Check if tag already exists
    const existingTagIndex = this.document.tags.findIndex((tag: any) => tag.name === name);
    
    if (existingTagIndex >= 0) {
      // Update existing tag
      this.document.tags[existingTagIndex] = {
        name,
        description: description || this.document.tags[existingTagIndex].description,
      };
    } else {
      // Add new tag
      this.document.tags.push({
        name,
        description: description || '',
      });
    }
  }

  /**
   * Generate the OpenAPI document
   */
  public generateDocument(): any {
    return JSON.parse(JSON.stringify(this.document));
  }

  /**
   * Generate the OpenAPI document as a JSON string
   */
  public generateJsonString(pretty: boolean = false): string {
    return JSON.stringify(this.document, null, pretty ? 2 : 0);
  }

  /**
   * Generate the OpenAPI document as YAML
   */
  public async generateYaml(): Promise<string> {
    try {
      const { dump } = await import('js-yaml') as any;
      return dump(this.document);
    } catch (error) {
      this.logger.error('Failed to generate YAML documentation', { error });
      throw new Error('YAML generation requires the js-yaml package to be installed');
    }
  }

  /**
   * Generate HTML documentation using ReDoc
   */
  public generateHtml(): string {
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${this.document.info.title} - API Documentation</title>
          <meta charset="utf-8"/>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <link href="https://fonts.googleapis.com/css?family=Montserrat:300,400,700|Roboto:300,400,700" rel="stylesheet">
          <style>
            body { margin: 0; padding: 0; }
          </style>
        </head>
        <body>
          <redoc spec-url="/api-docs.json" disable-search hide-download-button></redoc>
          <script src="https://cdn.jsdelivr.net/npm/redoc@next/bundles/redoc.standalone.js"></script>
        </body>
      </html>
    `;
  }
}

export const apiDocumentationService = ApiDocumentationService.getInstance();

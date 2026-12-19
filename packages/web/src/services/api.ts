/**
 * API service for making HTTP requests
 */

// Get the API URL from environment variables or use a default
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

// Request options type
interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  headers?: Record<string, string>;
  body?: any;
  auth?: boolean;
}

// API error type
export class ApiError extends Error {
  status: number;
  data?: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

/**
 * Make an API request
 * @param endpoint API endpoint (without base URL)
 * @param options Request options
 * @returns Promise with response data
 */
export async function apiRequest<T = any>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    headers = {},
    body,
    auth = false,
  } = options;

  // Build request URL
  const url = `${API_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  // Prepare headers
  const requestHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...headers,
  };

  // Add auth token if required
  if (auth) {
    const token = localStorage.getItem('socra_auth_token');
    if (token) {
      requestHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  // Prepare request options
  const requestOptions: RequestInit = {
    method,
    headers: requestHeaders,
    credentials: 'include',
  };

  // Add body for non-GET requests
  if (body && method !== 'GET') {
    requestOptions.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, requestOptions);
    
    // Parse response data
    let data;
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    // Handle error responses
    if (!response.ok) {
      throw new ApiError(
        data.message || 'An error occurred while making the request',
        response.status,
        data
      );
    }

    return data as T;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    
    throw new ApiError(
      error instanceof Error ? error.message : 'Network error',
      0
    );
  }
}

/**
 * API service with convenience methods for common HTTP operations
 */
export const ApiService = {
  /**
   * Make a GET request
   * @param endpoint API endpoint
   * @param options Request options
   * @returns Promise with response data
   */
  get: <T = any>(endpoint: string, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> => {
    return apiRequest<T>(endpoint, { ...options, method: 'GET' });
  },

  /**
   * Make a POST request
   * @param endpoint API endpoint
   * @param data Request body data
   * @param options Request options
   * @returns Promise with response data
   */
  post: <T = any>(endpoint: string, data: any, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> => {
    return apiRequest<T>(endpoint, { ...options, method: 'POST', body: data });
  },

  /**
   * Make a PUT request
   * @param endpoint API endpoint
   * @param data Request body data
   * @param options Request options
   * @returns Promise with response data
   */
  put: <T = any>(endpoint: string, data: any, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> => {
    return apiRequest<T>(endpoint, { ...options, method: 'PUT', body: data });
  },

  /**
   * Make a PATCH request
   * @param endpoint API endpoint
   * @param data Request body data
   * @param options Request options
   * @returns Promise with response data
   */
  patch: <T = any>(endpoint: string, data: any, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> => {
    return apiRequest<T>(endpoint, { ...options, method: 'PATCH', body: data });
  },

  /**
   * Make a DELETE request
   * @param endpoint API endpoint
   * @param options Request options
   * @returns Promise with response data
   */
  delete: <T = any>(endpoint: string, options: Omit<RequestOptions, 'method'> = {}): Promise<T> => {
    return apiRequest<T>(endpoint, { ...options, method: 'DELETE' });
  },
};

export default ApiService;

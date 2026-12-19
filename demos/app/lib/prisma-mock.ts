/**
 * This file provides a mock implementation of @prisma/client
 * It redirects all database operations to HybridStorage
 */
import { hybridStorage } from '../../lib/hybrid/index';
import { prisma } from './prisma';

// Re-export all types from our compatibility layer
export * from '../types/prisma-types';

// Export a mock PrismaClient that uses our compatibility layer
export class PrismaClient {
  user: any;
  activityLog: any;
  badge: any;
  userBadge: any;
  goal: any;
  userGoal: any;
  proposal: any;
  poll: any;
  pollOption: any;
  pollVote: any;
  verification: any;
  private initialized: boolean = false;
  
  // Add $disconnect method required by Prisma clients
  async $disconnect() {
    console.log('Mock PrismaClient.$disconnect called');
    return Promise.resolve();
  }
  
  constructor() {
    try {
      // Immediately initialize all models to use our prisma compatibility layer
      this.user = prisma.user;
      
      // Other models can be added as needed
      this.activityLog = {
        create: async (data: any) => {
          console.log('Mock activityLog.create called', data);
          return { id: 'mock-id', ...data.data };
        },
        findMany: async (params: any = {}) => {
          console.log('Mock activityLog.findMany called', params);
          return [];
        }
      };
      
      this.initialized = true;
      console.log('PrismaClient successfully initialized');
    } catch (error) {
      console.error('Failed to initialize PrismaClient:', error);
      // Don't set initialized to true, so methods will know to handle the error
    }
  }
  
  // Helper method to check if client is initialized
  isInitialized() {
    return this.initialized;
  }
}

// Create a global singleton instance
let globalPrismaClient: PrismaClient | null = null;

// Export a function to get the singleton instance
export function getPrismaClient(): PrismaClient {
  if (!globalPrismaClient) {
    globalPrismaClient = new PrismaClient();
  }
  return globalPrismaClient;
}

// Export a singleton instance for backward compatibility
export const mockPrismaClient = getPrismaClient();

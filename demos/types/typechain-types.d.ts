// This file helps TypeScript understand the typechain-types module
declare module 'typechain-types' {
  // Re-export everything from the typechain-types directory
  export * from './typechain-types';
}

// Declare the module for TypeScript to recognize the types
declare module 'typechain-types/*' {
  const content: any;
  export default content;
}

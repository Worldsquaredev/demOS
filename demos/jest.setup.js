require('@testing-library/jest-dom');

// A voting-duty run kicked in the background by a route must finish inside
// its own test file (see __demosDutyIdle in app/lib/voting/duty.ts).
afterAll(async () => {
  const idle = globalThis.__demosDutyIdle;
  if (typeof idle === 'function') await idle();
});

// Every Jest worker gets its own data dir: suites write keystore and
// test-sigchain files, and a shared `.data` both races between parallel
// workers and could touch a developer's real local data.
if (!process.env.DEMOS_DATA_DIR) {
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const dir = path.join(os.tmpdir(), `demos-jest-${process.pid}-${process.env.JEST_WORKER_ID || '0'}`);
  fs.mkdirSync(dir, { recursive: true });
  process.env.DEMOS_DATA_DIR = dir;
}
//Polyfill for TextEncoder/TextDecoder in Node <18
if (typeof global.TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
}

// Node's TextEncoder returns Node-realm bytes; multiformats uses instanceof.
global.Uint8Array = new global.TextEncoder().encode('').constructor;

// jsdom omits Node's web streams and fetch globals used by next/server.
const { ReadableStream, WritableStream, TransformStream } = require('stream/web');
Object.assign(global, { ReadableStream, WritableStream, TransformStream });
const { Request, Response, Headers, FormData } = require('undici');
Object.assign(global, { Request, Response, Headers, FormData });

// jsdom has no layout engine; Radix components still need the observer API.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom's getter-only crypto lacks subtle; use real Web Crypto rather than
// a partial digest mock (which also lacks getRandomValues/randomUUID).
Object.defineProperty(global, 'crypto', {
  configurable: true,
  value: require('crypto').webcrypto,
});

// Mock IndexedDB
const { JSDOM } = require('jsdom');
// Polyfill for TextEncoder/TextDecoder in Node <18
if (typeof global.TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
}

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;

// Mock the IDBFactory
const { IDBFactory } = require('shelving-mock-indexeddb');
global.indexedDB = new IDBFactory();

// Mock the IDBKeyRange
const { IDBKeyRange } = require('shelving-mock-indexeddb');
global.IDBKeyRange = IDBKeyRange;

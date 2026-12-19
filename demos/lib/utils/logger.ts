import pino from 'pino';
import pinoPretty from 'pino-pretty';

const isProduction = process.env.NODE_ENV === 'production';

// Create a pretty print stream for development
const prettyPrint = pinoPretty({
  colorize: true,
  translateTime: 'SYS:standard',
  ignore: 'pid,hostname',
  messageFormat: '{levelLabel} {msg}',
  customLevels: {
    debug: 20,
    info: 30,
    warn: 40,
    error: 50,
    fatal: 60
  },
  useOnlyCustomLevels: true,
  customColors: 'debug:blue,info:green,warn:yellow,error:red,fatal:red'
});

// Create the logger instance
const logger = pino({
  level: process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
  ...(isProduction 
    ? {}
    : {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          }
        }
      }
  ),
  base: undefined, // Remove pid and hostname in production
  timestamp: () => `,"time":"${new Date().toISOString()}"`,
  formatters: {
    level: (label) => ({ level: label }),
    bindings: () => ({}), // Don't include bindings
  },
  // Add custom log methods
  customLevels: {
    debug: 20,
    info: 30,
    warn: 40,
    error: 50,
    fatal: 60
  },
  // Redact sensitive information
  redact: {
    paths: [
      'password',
      '*.password',
      '*.password.*',
      'token',
      '*.token',
      '*.token.*',
      'authorization',
      '*.authorization',
      '*.authorization.*',
    ],
    remove: true
  },
  // Enable pretty print in development
  ...(isProduction ? {} : { prettyPrint: { colorize: true } })
}, isProduction ? undefined : prettyPrint);

// Add a child logger factory
logger.child = (bindings) => {
  return logger.child(bindings);
};

// Export the logger
const log = logger;
export { log };
export default logger;

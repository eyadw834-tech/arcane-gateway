import { workerConfig } from './config.js';
import { createLogger } from '../shared/logger.js';
import { startWorker } from './app.js';

const logger = createLogger(workerConfig.logLevel, `worker:${workerConfig.id}`);

const worker = await startWorker({ config: workerConfig, logger });

const shutdown = async (signal) => {
  logger.info({ signal }, 'worker shutting down');
  await worker.stop();
  process.exit(0);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason?.message || String(reason) }, 'unhandled rejection'));

import { coordinatorConfig } from './config.js';
import { createLogger } from '../shared/logger.js';
import { startCoordinator } from './app.js';
import { startEmbeddedWorker } from './embedded-worker.js';

const logger = createLogger(coordinatorConfig.logLevel, 'coordinator');

const coordinator = await startCoordinator({
  config: coordinatorConfig,
  logger,
  startEmbeddedWorker: coordinatorConfig.embeddedWorker
    ? ({ logger: childLogger }) => startEmbeddedWorker({ coordinatorConfig, logger: childLogger })
    : null
});

const shutdown = async (signal) => {
  logger.info({ signal }, 'coordinator shutting down');
  await coordinator.stop();
  process.exit(0);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason?.message || String(reason) }, 'unhandled rejection'));

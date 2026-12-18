import { coordinatorConfig } from './coordinator/config.js';
import { createLogger } from './shared/logger.js';
import { startCoordinator } from './coordinator/app.js';
import { startEmbeddedWorker } from './coordinator/embedded-worker.js';

const logger = createLogger(coordinatorConfig.logLevel, 'arcane');

const coordinator = await startCoordinator({
  config: coordinatorConfig,
  logger,
  startEmbeddedWorker: coordinatorConfig.embeddedWorker
    ? ({ logger: childLogger }) => startEmbeddedWorker({ coordinatorConfig, logger: childLogger })
    : null
});

const shutdown = async (signal) => {
  logger.info({ signal }, 'shutting down');
  await coordinator.stop();
  process.exit(0);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason?.message || String(reason) }, 'unhandled rejection'));

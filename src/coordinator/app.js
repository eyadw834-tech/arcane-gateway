import http from 'node:http';
import path from 'node:path';
import { createLogger } from '../shared/logger.js';
import { ManagementStore } from './management.js';
import { Registry } from './registry.js';
import { PairingService } from './service.js';
import { createCoordinatorServer } from './http.js';
import { startTelegramBot } from './telegram.js';

export async function startCoordinator({
  config,
  logger = createLogger(config.logLevel, 'coordinator'),
  startEmbeddedWorker = null
}) {
  const registry = new Registry({
    maxTotalSessions: config.maxTotalSessions,
    workerStaleMs: config.workerStaleMs,
    logger
  });
  const management = new ManagementStore({
    file: path.resolve(config.managementFile || './data/management.json'),
    logger
  });
  await management.init();

  const service = new PairingService({ registry, config, logger, management });

  const app = createCoordinatorServer({ registry, service, config, logger });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(config.port, config.host, resolve));
  logger.info({ port: config.port, cap: registry.totalCap() }, 'coordinator listening');

  let bot = null;
  try {
    bot = await startTelegramBot({ service, registry, config, logger });
  } catch (err) {
    logger.error({ err: err.message }, 'telegram bot failed to start — web stays up');
  }

  let worker = null;
  if (startEmbeddedWorker) {
    try {
      worker = await startEmbeddedWorker({ logger });
      logger.info({ id: worker.manager ? 'embedded' : '?', cap: worker.manager?.cap }, 'embedded worker started');
    } catch (err) {
      logger.error({ err: err.message }, 'embedded worker failed — coordinator runs without it');
    }
  }

  const stop = async () => {
    registry.close();
    try {
      await bot?.stop();
    } catch {
      /* ignore */
    }
    await worker?.stop?.();
    await new Promise((resolve) => server.close(resolve));
  };

  return { registry, service, management, server, bot, worker, stop };
}

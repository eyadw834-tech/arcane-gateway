import { workerConfig } from '../worker/config.js';
import { startWorker } from '../worker/app.js';
import { createLogger } from '../shared/logger.js';

/**
 * ووركر جوه نفس البروسيس — للبداية على صندوق واحد.
 * بيستخدم نفس متغيرات WORKER_* وبيتكلم مع الكوردينيتور على 127.0.0.1.
 */
export async function startEmbeddedWorker({ coordinatorConfig, logger }) {
  if (!coordinatorConfig.coordinatorToken || !coordinatorConfig.workerSecret) {
    throw new Error('COORDINATOR_TOKEN و WORKER_SECRET لازم يكونوا موجودين عشان الووركر المدمج يشتغل');
  }
  const config = {
    ...workerConfig,
    id: workerConfig.id || 'embedded',
    label: workerConfig.label || 'embedded',
    coordinatorUrl: `http://127.0.0.1:${coordinatorConfig.port}`,
    coordinatorToken: coordinatorConfig.coordinatorToken,
    secret: coordinatorConfig.workerSecret
  };
  return startWorker({ config, logger: createLogger(config.logLevel, `worker:${config.id}`) });
}

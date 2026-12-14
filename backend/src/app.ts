import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { openApiDocument } from './config/openapi.js';
import type { Db } from './db/database.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRouter } from './routes/index.js';

export interface AppOptions {
  db: Db;
  /** Hook for tests/modules to add routes before the 404 and error handlers. */
  configure?: (app: Express) => void;
}

export function createApp({ db, configure }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy) app.set('trust proxy', env.trustProxy);
  // Swagger UI needs inline scripts, so the strict CSP is skipped for /api/docs only.
  app.use(/^(?!\/api\/docs).*/, helmet());
  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/docs.json', (_req, res) => res.json(openApiDocument));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));
  app.use('/api', apiRouter(db));

  configure?.(app);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

import cors from 'cors';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { env } from './config/env';
import { toErrorResponse } from './http/errors';
import sessionsRouter from './routes/sessions';

export function createApp() {
  const app = express();

  app.use(cors({ origin: env.CLIENT_ORIGIN }));
  app.use(express.json());

  app.get('/api/health', (_request, response) => {
    response.json({ ok: true, service: 'ruleta-familiar', version: '0.1.0' });
  });

  app.use('/api/sessions', sessionsRouter);

  app.use(
    (error: unknown, _request: Request, response: Response, _next: NextFunction) => {
      const { status, body } = toErrorResponse(error);
      response.status(status).json(body);
    },
  );

  return app;
}

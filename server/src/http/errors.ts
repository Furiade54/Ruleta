import { ZodError } from 'zod';
import { GameError } from '../game/errors';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export function toErrorResponse(error: unknown): {
  status: number;
  body: ErrorBody;
} {
  if (error instanceof HttpError) {
    return {
      status: error.status,
      body: { error: { code: error.code, message: error.message } },
    };
  }

  if (error instanceof GameError) {
    return {
      status: 409,
      body: { error: { code: error.code, message: error.message } },
    };
  }

  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return {
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: firstIssue?.message ?? 'Datos inválidos.',
        },
      },
    };
  }

  console.error(error);
  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Error interno del servidor.',
      },
    },
  };
}

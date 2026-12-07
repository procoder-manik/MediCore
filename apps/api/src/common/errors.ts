import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import type { z } from 'zod';

export class AppError extends HttpException {
  constructor(status: number, readonly code: string, message: string, readonly fields?: string[]) {
    super(message, status);
  }
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(400, 'VALIDATION', 'Check the highlighted fields', result.error.issues.map((i) => i.path.join('.')));
  }
  return result.data;
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('errors');

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = randomUUID();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    // The health check relies on its own body.
    if (error instanceof HttpException && !(error instanceof AppError) && status === 503) {
      res.status(status).json(error.getResponse());
      return;
    }
    if (status >= 500) this.logger.error(`${requestId} ${error instanceof Error ? error.stack : 'unknown error'}`);
    const app = error instanceof AppError ? error : null;
    res.status(status).json({
      code: app?.code ?? (status === 404 ? 'NOT_FOUND' : status < 500 ? 'BAD_REQUEST' : 'INTERNAL'),
      message: app?.message ?? (status < 500 ? 'Request refused' : 'Something went wrong'),
      requestId,
      ...(app?.fields ? { fields: app.fields } : {}),
    });
  }
}

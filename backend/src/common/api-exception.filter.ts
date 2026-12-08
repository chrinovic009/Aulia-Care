import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { describeServerError } from './api-error';

/**
 * Every error that is not an HTTP exception used to reach the screens as
 * « Internal server error ». It now carries a code, a French explanation and,
 * for an unexpected error, a short reference also written in the server log
 * with the full technical detail (never sent to the browser).
 */
@Catch()
export class ApiExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('Erreur');

  catch(exception: unknown, host: ArgumentsHost) {
    if (exception instanceof HttpException || host.getType() !== 'http') return super.catch(exception, host);
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<{ method?: string; originalUrl?: string }>();
    if (res.headersSent) return super.catch(exception, host);
    const answer = describeServerError(exception);
    const reference = randomUUID().slice(0, 8).toUpperCase();
    const route = `${req.method ?? ''} ${(req.originalUrl ?? '').split('?')[0]}`;
    const detail = exception instanceof Error ? exception.stack ?? exception.message : String(exception);
    if (answer.status >= 500) this.logger.error(`[${reference}] ${route} -> ${answer.code}`, detail);
    else this.logger.warn(`[${reference}] ${route} -> ${answer.code} : ${exception instanceof Error ? exception.message.split('\n').slice(-1)[0] : ''}`);
    res.status(answer.status).json({ statusCode: answer.status, code: answer.code, message: answer.message, reference });
  }
}

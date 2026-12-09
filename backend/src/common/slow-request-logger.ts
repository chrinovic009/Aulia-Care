import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** The screens give up after 10 s: a request slower than this is worth a log line. */
export const SLOW_REQUEST_MS = 3000;

/**
 * Logs every request slower than 3 s, or abandoned by the browser, with its
 * route and duration (never its query string or body): these lines say which
 * request to speed up when a screen shows « Le serveur n’a pas répondu à temps ».
 */
export function slowRequestLogger(logger = new Logger('RequeteLente')) {
  return (req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    const route = `${req.method} ${req.originalUrl.split('?')[0]}`;
    res.on('finish', () => {
      const elapsed = Date.now() - started;
      if (elapsed >= SLOW_REQUEST_MS) logger.warn(`${route} -> ${res.statusCode} en ${elapsed} ms`);
    });
    res.on('close', () => {
      if (!res.writableFinished) logger.warn(`${route} abandonnée par le navigateur après ${Date.now() - started} ms`);
    });
    next();
  };
}

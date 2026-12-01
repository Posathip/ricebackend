import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { map, Observable } from 'rxjs';
import { decimalsToNumbers } from './decimal';

/** Finance routes already return Decimal amounts as fixed strings ("80.00") by contract. */
const DECIMAL_STRING_ROUTE_PREFIX = '/finance';

/**
 * Keeps the JSON contract of the former Float columns: Decimal values leave the API as numbers,
 * except under /finance where Decimal strings are the agreed format.
 */
@Injectable()
export class DecimalJsonInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const url = context.switchToHttp().getRequest<FastifyRequest>().url ?? '';
    if (url.startsWith(DECIMAL_STRING_ROUTE_PREFIX)) return next.handle();
    return next.handle().pipe(map((body: unknown) => decimalsToNumbers(body)));
  }
}

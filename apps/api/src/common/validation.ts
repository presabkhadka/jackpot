import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { ApiException } from './api-exception.js';

/** Global pipe: validates any @Body/@Query/@Param that declares `{ schema }` (zod from @jackpot/shared). */
export const schemaValidationPipe = new StandardSchemaValidationPipe({
  exceptionFactory: (issues) =>
    new ApiException(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_FAILED',
      'Request validation failed',
      issues.map((i) => ({
        path: (i.path ?? []).map((p) => (typeof p === 'object' ? p.key : p)).join('.'),
        message: i.message,
      })),
    ),
});

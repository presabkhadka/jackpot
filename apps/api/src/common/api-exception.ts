import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorCode } from '@jackpot/shared';

/** Error with a stable machine-readable `code` (see ApiErrorCode in @jackpot/shared). */
export class ApiException extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message, status);
  }
}

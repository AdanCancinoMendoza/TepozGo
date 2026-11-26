import { HttpException, HttpStatus } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';

export interface StructuredRpcError {
  statusCode: number;
  message: string;
  error?: string;
}

export function throwRpcHttpError(
  statusCode: HttpStatus,
  message: string,
  error?: string,
): never {
  throw new RpcException({
    statusCode,
    message,
    error: error || HttpStatus[statusCode],
  } satisfies StructuredRpcError);
}

export function unwrapRpcError(err: unknown): HttpException {
  if (err instanceof HttpException) {
    return err;
  }

  const candidate =
    typeof err === 'object' && err !== null && 'error' in err
      ? (err as { error: unknown }).error
      : err;

  if (
    typeof candidate === 'object' &&
    candidate !== null &&
    'statusCode' in candidate &&
    'message' in candidate
  ) {
    const typed = candidate as StructuredRpcError;
    return new HttpException(
      {
        statusCode: typed.statusCode,
        message: typed.message,
        error: typed.error,
      },
      typed.statusCode,
    );
  }

  const message =
    typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message: unknown }).message)
      : 'Error interno en microservicio';

  return new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR);
}

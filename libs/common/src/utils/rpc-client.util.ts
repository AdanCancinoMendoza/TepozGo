import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { unwrapRpcError } from './rpc-error.util';

export async function sendRpc<TResponse = unknown, TPayload = unknown>(
  client: ClientProxy,
  pattern: string,
  payload: TPayload,
  timeoutMs = 10000,
): Promise<TResponse> {
  try {
    return await firstValueFrom(client.send<TResponse, TPayload>(pattern, payload).pipe(timeout(timeoutMs)));
  } catch (err) {
    throw unwrapRpcError(err);
  }
}

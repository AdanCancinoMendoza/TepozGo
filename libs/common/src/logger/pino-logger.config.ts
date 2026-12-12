import { Params } from 'nestjs-pino';

function hasPinoPretty(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export function buildPinoLoggerConfig(serviceName: string): Params {
  const isDev = process.env.NODE_ENV !== 'production';
  const usePretty = isDev && hasPinoPretty();
  return {
    pinoHttp: {
      name: serviceName,
      level: isDev ? 'debug' : 'info',
      redact: [
        'req.headers.authorization',
        'req.body.password',
        'req.body.idToken',
        'req.body.refreshToken',
        'req.body.code',
      ],
      transport: usePretty
        ? {
            target: 'pino-pretty',
            options: {
              colorize: true,
              singleLine: true,
              translateTime: 'SYS:HH:MM:ss',
            },
          }
        : undefined,
    },
  };
}

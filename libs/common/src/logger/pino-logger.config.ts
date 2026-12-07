import { Params } from 'nestjs-pino';

export function buildPinoLoggerConfig(serviceName: string): Params {
  const isDev = process.env.NODE_ENV !== 'production';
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
      transport: isDev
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

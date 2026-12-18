import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import * as compression from 'compression';

export const LOCAL_NETWORK_ORIGIN = /^http:\/\/((192\.168(\.\d{1,3}){2}|10(\.\d{1,3}){3}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}):3000|[a-z0-9-]+\.local(:3000)?)$/i;

// Everything the running server and the tests share, so tests exercise the same pipes and prefix.
export function configureApp(app: INestApplication, config: ConfigService) {
  // Behind a reverse proxy the rate limiter must see the visitor's address, not the proxy's
  const proxyHops = Number(config.get('TRUST_PROXY_HOPS', '0'));
  if (proxyHops > 0) (app as any).getHttpAdapter().getInstance().set('trust proxy', proxyHops);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use((compression as any)());

  const corsOrigins: (string | RegExp)[] = config.get<string>('CORS_ORIGINS', 'http://localhost:3000').split(',').map(s => s.trim());
  if (process.env.NODE_ENV !== 'production') {
    corsOrigins.push('http://localhost:3000', 'http://127.0.0.1:3000');
    corsOrigins.push(LOCAL_NETWORK_ORIGIN);
  }
  app.enableCors({ origin: corsOrigins, credentials: true });

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
}

import {
  BadRequestException,
  ClassSerializerInterceptor,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import helmet from 'helmet';
import { CORS_ORIGINS } from './config/cors-origins';

async function bootstrap(): Promise<void> {
  const logger = new Logger('bootstrap');
  logger.log('NODE_ENV =', JSON.stringify(process.env.NODE_ENV));
  logger.log('[CORS] lista efetiva:', CORS_ORIGINS);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // CONTROLA A ENTRADA DE DADOS DA REQUISIÇÃO
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
      exceptionFactory: (errors) => {
        const messages = errors.flatMap((error) =>
          Object.values(error.constraints || {}),
        );
        logger.error(messages);
        return new BadRequestException(messages);
      },
    }),
  );
  // CONTROLA A SAIDA DE DADOS
  app.useGlobalInterceptors(
    new ClassSerializerInterceptor(app.get(Reflector), {
      strategy: 'excludeAll', // Exclui tudo, só expõe com @Expose
    }),
  );
  //cabeçalhos HTTP de segurança a aplicações web.
  app.use(helmet());
  // EXTRAI OS DADOS DO COOKIE
  app.use(cookieParser());
  // CONTROLA A PORTA DE ACESSO

  // Render fica atrás de proxy: sem isso, req.ip e req.secure ficam errados
  app.set('trust proxy', 1);

  app.enableCors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      cb(null, CORS_ORIGINS.includes(origin));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'Accept',
      'Origin',
    ],
  });

  // Encerra conexões e cron jobs corretamente no SIGTERM do Render
  app.enableShutdownHooks();

  const port = process.env.PORT ?? 3000;
  await app.listen(port, '0.0.0.0');
  logger.log(
    `🚀 Backend rodando em ${process.env.RENDER_EXTERNAL_URL ?? 'http://localhost'}:${port}`,
  );
  logger.log(`🔌 WebSocket disponível em ws://localhost:${port}/estado-ativo`);
}

bootstrap().catch((error) => {
  new Logger('Bootstrap').error('Falha ao iniciar a aplicação', error);
  process.exit(1);
});

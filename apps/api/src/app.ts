import "reflect-metadata";

import type { INestApplication, LoggerService } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from "@nestjs/swagger";

import { ApiModule, type ApiDependencies } from "./app.module.js";
import { requestContext } from "./common/request-context.js";

export type CreateAppOptions = ApiDependencies & { logger?: LoggerService | false };

export function openApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("KashCare API")
    .setDescription(
      "Every request runs as the signed-in user, so the database's row-level security applies. " +
        "Send a Supabase Auth access token as a Bearer token."
    )
    .setVersion("0.1.0")
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}

export async function createApp(options: CreateAppOptions): Promise<NestExpressApplication> {
  const { logger, ...deps } = options;
  const app = await NestFactory.create<NestExpressApplication>(ApiModule.register(deps), {
    logger: logger ?? ["error", "warn"],
    bodyParser: false,
    // Keeps the exact bytes of JSON bodies for checking gateway callback signatures.
    rawBody: true,
  });

  app.set("trust proxy", deps.config.trustProxy);
  app.disable("x-powered-by");
  app.useBodyParser("json", { limit: "100kb" });
  app.use(requestContext);
  app.useSecurityHeaders();
  app.enableCors({
    origin: deps.config.appOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id"],
    credentials: false,
    maxAge: 600,
  });
  app.enableShutdownHooks();

  if (deps.config.docs) {
    const document = openApiDocument(app);
    SwaggerModule.setup("docs", app, document, { jsonDocumentUrl: "openapi.json" });
  }
  return app;
}

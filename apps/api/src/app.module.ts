import { type DynamicModule, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";

import { AssessmentsController } from "./assessments/assessments.controller.js";
import { ClientAssessmentsController } from "./assessments/client-assessments.controller.js";
import { ClientAssessmentLinksController, PublicAssessmentLinksController } from "./assessments/links.controller.js";
import { BillingSettingsController, InvoicesController, UnbilledSessionsController } from "./billing/billing.controller.js";
import { BillingReportsController } from "./billing/reports.controller.js";
import { MockGatewayController, MockGatewayWebhookController, PublicPaymentLinksController } from "./payments/pay.controller.js";
import { createPayments } from "./payments/gateway.js";
import { ClientMessagesController, ReminderSettingsController } from "./messaging/messaging.controller.js";
import { createMessaging } from "./messaging/sender.js";
import { ClientResourceSharesController, PublicResourceLinksController, ResourcesController } from "./resources/resources.controller.js";
import { AuthGuard } from "./auth/auth.guard.js";
import type { TokenVerifier } from "./auth/token-verifier.js";
import { ClientsController } from "./clients/clients.controller.js";
import { ApiExceptionFilter } from "./common/exception-filter.js";
import type { ApiConfig } from "./config.js";
import type { Database } from "./db/database.js";
import { HealthController } from "./health/health.controller.js";
import { MeController } from "./me/me.controller.js";
import { API_CONFIG, DATABASE, MESSAGING, PAYMENTS, TOKEN_VERIFIER } from "./tokens.js";

export type ApiDependencies = {
  config: ApiConfig;
  database: Database;
  verifier: TokenVerifier;
  /** Requests per minute per client address. */
  rateLimit?: number;
};

@Module({})
export class ApiModule {
  static register(deps: ApiDependencies): DynamicModule {
    return {
      module: ApiModule,
      imports: [ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: deps.rateLimit ?? 300 }])],
      controllers: [HealthController, MeController, ClientsController, AssessmentsController, ClientAssessmentsController, ClientAssessmentLinksController, PublicAssessmentLinksController, BillingSettingsController, InvoicesController, UnbilledSessionsController, BillingReportsController, PublicPaymentLinksController, MockGatewayController, MockGatewayWebhookController, ResourcesController, ClientResourceSharesController, PublicResourceLinksController, ReminderSettingsController, ClientMessagesController],
      providers: [
        { provide: API_CONFIG, useValue: deps.config },
        { provide: DATABASE, useValue: deps.database },
        { provide: TOKEN_VERIFIER, useValue: deps.verifier },
        { provide: MESSAGING, useValue: createMessaging(deps.config.messaging, deps.database) },
        { provide: PAYMENTS, useValue: createPayments(deps.config.paymentGateway, deps.config.gatewaySecret, deps.database) },
        // Order matters: rate limit first, then authentication.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    };
  }
}

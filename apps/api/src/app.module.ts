import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AccessService } from "./common/access.service";
import { ActivityService } from "./common/activity.service";
import { SessionGuard } from "./common/auth";
import { ApiExceptionFilter } from "./common/errors";
import { PrismaService } from "./common/prisma.service";
import { storageProvider } from "./common/storage.provider";
import { CONFIG, loadConfig } from "./config";
import { QueueService } from "./jobs/queue.service";
import { RealtimeController } from "./realtime/realtime.controller";
import { RealtimeService } from "./realtime/realtime.service";
import { AiController } from "./modules/ai/ai.controller";
import { AuthController } from "./modules/auth/auth.controller";
import { BillingController } from "./modules/billing/billing.controller";
import { CollaborationController } from "./modules/collaboration/collaboration.controller";
import { ExportsController } from "./modules/exports/exports.controller";
import { FilesController } from "./modules/files/files.controller";
import { HealthController } from "./modules/health/health.controller";
import { MediaController } from "./modules/media/media.controller";
import { NotificationsController } from "./modules/notifications/notifications.controller";
import { ProjectsController } from "./modules/projects/projects.controller";
import { UploadsController } from "./modules/uploads/uploads.controller";
import { InvitesController, WorkspacesController } from "./modules/workspaces/workspaces.controller";
import { WorkspacesService } from "./modules/workspaces/workspaces.service";

@Module({
  imports: [ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN ?? 600) }])],
  controllers: [
    HealthController, AuthController, WorkspacesController, InvitesController, ProjectsController, MediaController,
    UploadsController, FilesController, ExportsController, AiController, CollaborationController, NotificationsController, BillingController, RealtimeController,
  ],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    PrismaService,
    AccessService,
    ActivityService,
    WorkspacesService,
    QueueService,
    RealtimeService,
    storageProvider,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule {}

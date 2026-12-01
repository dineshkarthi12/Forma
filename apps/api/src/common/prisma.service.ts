import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@forma/database";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

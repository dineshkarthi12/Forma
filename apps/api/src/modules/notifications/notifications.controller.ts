import { Controller, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import { paginationQuery } from "@forma/shared";
import { CurrentUser, type AuthUser } from "../../common/auth";
import { PrismaService } from "../../common/prisma.service";
import { notificationDto, pageArgs, toPage } from "../../common/serialize";
import { parse } from "../../common/zod";

@Controller("notifications")
export class NotificationsController {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() q: unknown) {
    const { cursor, limit } = parse(paginationQuery, q);
    const rows = await this.prisma.notification.findMany({ where: { userId: user.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...pageArgs(cursor, limit) });
    const page = toPage(rows, limit);
    const unread = await this.prisma.notification.count({ where: { userId: user.id, readAt: null } });
    return { items: page.items.map(notificationDto), nextCursor: page.nextCursor, unread };
  }

  @HttpCode(204)
  @Post(":id/read")
  async read(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
  }

  @HttpCode(204)
  @Post("read-all")
  async readAll(@CurrentUser() user: AuthUser) {
    await this.prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  }
}

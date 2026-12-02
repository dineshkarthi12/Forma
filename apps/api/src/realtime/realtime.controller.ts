import { Controller, HttpCode, Inject, Post } from "@nestjs/common";
import { CurrentUser, type AuthUser } from "../common/auth";
import { RealtimeService } from "./realtime.service";

@Controller("realtime")
export class RealtimeController {
  constructor(@Inject(RealtimeService) private realtime: RealtimeService) {}

  /** Exchanges the caller's session (cookie or bearer) for a single-use WebSocket ticket. */
  @HttpCode(200)
  @Post("ticket")
  ticket(@CurrentUser() user: AuthUser) {
    return this.realtime.issueTicket(user.id);
  }
}

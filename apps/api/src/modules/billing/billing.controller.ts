import { Controller, Get, Inject, Param, Post } from "@nestjs/common";
import { AccessService } from "../../common/access.service";
import { CurrentUser, Public, type AuthUser } from "../../common/auth";
import { ApiError } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { AI_MONTHLY_LIMIT } from "../ai/ai.controller";

export const PLANS = [
  { id: "FREE", name: "Free", priceMonthly: 0, storageGb: 5, aiJobs: AI_MONTHLY_LIMIT.FREE, seats: 1, features: ["Photo & video editing", "Web, mobile and desktop apps", "1080p export"] },
  { id: "PRO", name: "Pro", priceMonthly: 24, storageGb: 1024, aiJobs: AI_MONTHLY_LIMIT.PRO, seats: 1, features: ["Everything in Free", "4K & ProRes export", "LUT library", "Review links"] },
  { id: "STUDIO", name: "Studio", priceMonthly: 59, storageGb: 10240, aiJobs: AI_MONTHLY_LIMIT.STUDIO, seats: 10, features: ["Everything in Pro", "Team roles & approvals", "Priority rendering", "Audit log"] },
] as const;

/**
 * Plans are real data; payment collection is not integrated yet. Checkout
 * reports PROVIDER_UNAVAILABLE instead of pretending to charge.
 */
@Controller()
export class BillingController {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(AccessService) private access: AccessService) {}

  @Public()
  @Get("billing/plans")
  plans() {
    return PLANS;
  }

  @Get("workspaces/:wid/subscription")
  async subscription(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    await this.access.membership(user.id, wid);
    const w = await this.prisma.workspace.findUniqueOrThrow({ where: { id: wid }, include: { subscription: true } });
    return { plan: w.plan, status: w.subscription?.status ?? "none", paymentsConfigured: !!process.env.STRIPE_SECRET_KEY };
  }

  @Post("workspaces/:wid/checkout")
  async checkout(@CurrentUser() user: AuthUser, @Param("wid") wid: string) {
    await this.access.require(user.id, wid, "workspace.billing");
    throw new ApiError("PROVIDER_UNAVAILABLE", "Online payments are not configured for this deployment yet");
  }
}

import {
  Body,
  Controller,
  Get,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import * as z from "zod/v4";
import { AdminGuard } from "./admin.guard.js";
import { GatewayHttpError } from "./errors.js";
import type { GateService } from "./gate.service.js";
import type { GatewayStore } from "./store/types.js";
import { GATE, STORE } from "./tokens.js";

const approvalStatusSchema = z.enum(["pending", "approved", "rejected", "consumed", "cancelled"]);
const policySchema = z.object({
  agentId: z.string().min(1),
  tool: z.string().min(1),
  action: z.enum(["allow", "ask", "deny"]),
  maxAmount: z.number().finite().positive().optional(),
});
const auditLimitSchema = z.coerce.number().int().min(1).max(1000).optional();

@Controller("admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    @Inject(GATE) private readonly gate: GateService,
    @Inject(STORE) private readonly store: GatewayStore,
  ) {}

  @Get("agents")
  listAgents() {
    return this.store.listAgents();
  }

  @Get("approvals")
  listApprovals(@Query("status") status?: string) {
    if (status === undefined) {
      return this.store.listApprovals();
    }
    const parsed = approvalStatusSchema.safeParse(status);
    if (!parsed.success) {
      throw new HttpException("Invalid approval status", 400);
    }
    return this.store.listApprovals(parsed.data);
  }

  @Post("approvals/:id/approve")
  async approve(@Param("id") id: string) {
    return this.run(() => this.gate.approve(id));
  }

  @Post("approvals/:id/reject")
  async reject(@Param("id") id: string) {
    return this.run(() => this.gate.reject(id));
  }

  @Post("agents/:id/revoke")
  async revoke(@Param("id") id: string) {
    return this.run(async () => {
      await this.gate.revoke(id);
      return { ok: true };
    });
  }

  @Post("agents/:id/restore")
  async restore(@Param("id") id: string) {
    return this.run(async () => {
      await this.gate.restore(id);
      return { ok: true };
    });
  }

  @Get("audit")
  audit(@Query("limit") limit?: string) {
    const parsed = auditLimitSchema.safeParse(limit);
    if (!parsed.success) {
      throw new HttpException("Invalid audit limit", 400);
    }
    return this.store.listAudit(parsed.data ?? 200);
  }

  @Post("policies")
  async setPolicy(@Body() body: unknown) {
    const parsed = policySchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException("Invalid policy payload", 400);
    }
    const agent = await this.store.getAgent(parsed.data.agentId);
    if (!agent) {
      throw new HttpException("Unknown agent", 404);
    }
    await this.store.setPolicy(parsed.data.agentId, {
      tool: parsed.data.tool,
      action: parsed.data.action,
      maxAmount: parsed.data.maxAmount,
    });
    return { ok: true };
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof GatewayHttpError) {
        throw new HttpException(error.message, error.status);
      }
      throw error;
    }
  }
}

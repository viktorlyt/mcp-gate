import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { AdminGuard } from "./admin.guard.js";
import type { GateService } from "./gate.service.js";
import type { GatewayStore } from "./store/types.js";
import { GATE, STORE } from "./tokens.js";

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
  listApprovals(@Query("status") status?: "pending" | "approved" | "rejected" | "consumed" | "cancelled") {
    return this.store.listApprovals(status);
  }

  @Post("approvals/:id/approve")
  approve(@Param("id") id: string) {
    return this.gate.approve(id);
  }

  @Post("approvals/:id/reject")
  reject(@Param("id") id: string) {
    return this.gate.reject(id);
  }

  @Post("agents/:id/revoke")
  async revoke(@Param("id") id: string) {
    await this.gate.revoke(id);
    return { ok: true };
  }

  @Post("agents/:id/restore")
  async restore(@Param("id") id: string) {
    await this.gate.restore(id);
    return { ok: true };
  }

  @Get("audit")
  audit(@Query("limit") limit?: string) {
    return this.store.listAudit(limit ? Number(limit) : 200);
  }

  @Post("policies")
  async setPolicy(
    @Body()
    body: {
      agentId: string;
      tool: string;
      action: "allow" | "ask" | "deny";
      maxAmount?: number;
    },
  ) {
    await this.store.setPolicy(body.agentId, {
      tool: body.tool,
      action: body.action,
      maxAmount: body.maxAmount,
    });
    return { ok: true };
  }
}

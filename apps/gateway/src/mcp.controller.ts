import { All, Controller, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { hashToken, readBearer } from "./crypto.js";
import type { GateService } from "./gate.service.js";
import { GATE, MCP } from "./tokens.js";

@Controller()
export class McpController {
  constructor(
    @Inject(GATE) private readonly gate: GateService,
    @Inject(MCP) private readonly mcp: { node: (req: Request, res: Response, body?: unknown) => Promise<void> },
  ) {}

  @All("mcp")
  async handle(@Req() req: Request, @Res() res: Response) {
    const token = readBearer(req.header("authorization"));
    if (!token) {
      res.status(401).json({ error: "Agent bearer token required" });
      return;
    }
    const agent = await this.gate.authenticate(hashToken(token));
    if (!agent) {
      res.status(401).json({ error: "Invalid agent token or policy store unavailable" });
      return;
    }
    (req as Request & { auth?: unknown }).auth = {
      token: "",
      clientId: agent.id,
      scopes: [],
    };
    await this.mcp.node(req, res, req.body);
  }
}

import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import type { GatewayConfig } from "./config.js";
import { readBearer, tokensMatch } from "./crypto.js";
import { CONFIG } from "./tokens.js";

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: GatewayConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const token = readBearer(request.header("authorization"));
    if (!token || !tokensMatch(token, this.config.adminToken)) {
      throw new UnauthorizedException("Admin token required");
    }
    return true;
  }
}

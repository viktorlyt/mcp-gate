import { SEARCH_WEB_COST } from "./types.js";
import { paymentAmount } from "./args.js";

export function estimateCost(tool: string, args: Record<string, unknown>): number {
  if (tool === "search_web") {
    return SEARCH_WEB_COST;
  }
  if (tool === "make_payment") {
    return Math.max(0, paymentAmount(args));
  }
  return 0;
}

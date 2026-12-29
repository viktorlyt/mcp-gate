export class GatewayHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GatewayHttpError";
  }
}

export function notFound(message: string): GatewayHttpError {
  return new GatewayHttpError(404, message);
}

export function conflict(message: string): GatewayHttpError {
  return new GatewayHttpError(409, message);
}

export function badRequest(message: string): GatewayHttpError {
  return new GatewayHttpError(400, message);
}

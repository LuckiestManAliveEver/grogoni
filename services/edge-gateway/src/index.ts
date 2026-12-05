import type { GatewayEnv } from "./config.js";
import { createGateway, type CircuitState } from "./gateway.js";

/** Cloudflare Worker entry. Everything testable lives in gateway.ts. */

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface CloudflareRequestMetadata {
  colo?: string;
}

/** Per isolate: the circuit state outlives a request, the gateway is rebuilt only on new env. */
const circuits = new Map<string, CircuitState>();
let built: { env: GatewayEnv; handle: ReturnType<typeof createGateway> } | null = null;

export default {
  async fetch(request: Request, env: GatewayEnv, context: WorkerExecutionContext) {
    if (built === null || built.env !== env) {
      const cache =
        typeof caches !== "undefined" && "default" in caches
          ? (caches as unknown as { default: Cache }).default
          : null;
      built = {
        env,
        handle: createGateway(env, {
          fetchOrigin: (originRequest) => fetch(originRequest),
          cache,
          waitUntil: (work) => context.waitUntil(work),
          circuits
        })
      };
    }
    const cf = (request as Request & { cf?: CloudflareRequestMetadata }).cf;
    return built.handle(request, {
      ip: request.headers.get("cf-connecting-ip"),
      colo: cf?.colo ?? null
    });
  }
};

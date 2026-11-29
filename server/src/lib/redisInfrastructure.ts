import { createHash, randomUUID } from "node:crypto";
import { createAdapter } from "@socket.io/redis-adapter";
import { RedisStore } from "rate-limit-redis";
import { createClient, type RedisClientType } from "redis";
import type { DefaultEventsMap, Server } from "socket.io";
import type { Logger } from "pino";
import type { Store } from "express-rate-limit";
import type { AppConfig } from "../config/env";
import type { IpRateLimiter } from "./ipRateLimiter";

const slidingWindowScript = `
  local now = tonumber(ARGV[1])
  local window = tonumber(ARGV[2])
  local limit = tonumber(ARGV[3])
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
  local count = redis.call('ZCARD', KEYS[1])
  if count >= limit then
    return 0
  end
  redis.call('ZADD', KEYS[1], now, ARGV[4])
  redis.call('PEXPIRE', KEYS[1], window)
  return 1
`;

export class RedisMessageRateLimiter implements IpRateLimiter {
  constructor(
    private readonly client: Pick<RedisClientType, "eval">,
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  async allow(ipAddress: string) {
    const key = createHash("sha256").update(ipAddress).digest("hex");
    const result = await this.client.eval(slidingWindowScript, {
      keys: [`glowminds:socket-rate:${key}`],
      arguments: [
        String(this.now()),
        String(this.windowMs),
        String(this.limit),
        randomUUID(),
      ],
    });
    return Number(result) === 1;
  }
}

function redisReply(
  value: unknown,
): boolean | number | string | Array<boolean | number | string> {
  if (
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => {
      if (
        typeof item === "boolean" ||
        typeof item === "number" ||
        typeof item === "string"
      ) {
        return item;
      }
      throw new Error("Redis rate-limit command returned an unsupported value");
    });
  }
  throw new Error("Redis rate-limit command returned an unsupported value");
}

export interface RedisInfrastructure {
  createRateLimitStore(prefix: string): Store;
  createMessageRateLimiter(limit: number, windowMs: number): IpRateLimiter;
  attachSocketAdapter<
    ClientToServerEvents extends DefaultEventsMap,
    ServerToClientEvents extends DefaultEventsMap,
    InterServerEvents extends DefaultEventsMap,
    SocketData,
  >(
    io: Server<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
  ): void;
  close(): Promise<void>;
}

export async function connectRedisInfrastructure(
  config: AppConfig,
  logger: Logger,
): Promise<RedisInfrastructure | undefined> {
  if (!config.REDIS_ENABLED || !config.REDIS_URL) {
    return undefined;
  }

  const publisher = createClient({ url: config.REDIS_URL });
  const subscriber = publisher.duplicate();
  const logClientError = (error: Error) => {
    logger.error(
      { errorName: error.name },
      "Redis connection reported an error",
    );
  };
  publisher.on("error", logClientError);
  subscriber.on("error", logClientError);
  await Promise.all([publisher.connect(), subscriber.connect()]);

  return {
    createRateLimitStore(prefix) {
      return new RedisStore({
        prefix,
        sendCommand: async (...args) =>
          redisReply(await publisher.sendCommand(args)),
      });
    },
    createMessageRateLimiter(limit, windowMs) {
      return new RedisMessageRateLimiter(publisher, limit, windowMs);
    },
    attachSocketAdapter(io) {
      io.adapter(createAdapter(publisher, subscriber));
    },
    async close() {
      await Promise.all([publisher.quit(), subscriber.quit()]);
    },
  };
}

import { createClient } from "redis";
import { redisConfig } from "../config/index.js";
import { WebError } from "../utilities/web-errors.js";

type RedisClient = ReturnType<typeof createClient>;

const unavailable = () => WebError.ServiceUnavailable("This feature is unavailable right now. Try again shortly.");

// Holds short-lived shared state (Google login attempts). Unlike PostgreSQL it does not block
// startup: while Redis is unreachable only the features that use it answer 503, and the client
// keeps reconnecting in the background.
export class Redis {
  private client?: RedisClient;
  private reachable = true;

  constructor(private readonly url?: string) {}

  // Starts connecting and returns at once (connect() would wait until Redis answers).
  connect() {
    if (!this.url || this.client) return;
    const client = this.client = createClient({
      url: this.url,
      // While disconnected, fail commands at once instead of queueing them until Redis is back.
      disableOfflineQueue: true,
      commandOptions: { timeout: 2_000 },
      socket: { connectTimeout: 5_000 },
    });
    client.on("ready", () => {
      this.reachable = true;
      console.log("Connected to Redis.");
    });
    // Required: without an "error" listener a dropped connection crashes the process.
    // It fires on every failed retry, so log once per outage.
    client.on("error", () => {
      if (!this.reachable) return;
      this.reachable = false;
      console.error("Cannot reach Redis. Google login answers 503 until it reconnects.");
    });
    // Rejects only when the client is closed (on shutdown); failures are retried and reported above.
    client.connect().catch(() => {});
  }

  // Runs commands; every Redis problem (missing setting, no connection, timeout) becomes a 503.
  async run<T>(commands: (client: RedisClient) => Promise<T>): Promise<T> {
    if (!this.url) throw new WebError(503, "MissingConfigError", "Set REDIS_URL in .env, then restart.");
    if (!this.client?.isReady) throw unavailable();
    try {
      return await commands(this.client);
    } catch {
      throw unavailable();
    }
  }

  async disconnect() {
    const client = this.client;
    this.client = undefined;
    // close() waits for replies to commands already sent; destroy() stops a reconnect loop.
    if (client?.isReady) await client.close(); else client?.destroy();
  }
}

export const redis = new Redis(redisConfig.url);

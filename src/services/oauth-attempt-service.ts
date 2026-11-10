import { googleAuthConfig } from "../config/index.js";
import { redis, type Redis } from "../db/redis.js";
import type { OAuthAttempt, OAuthAttemptStore } from "../schemas/google-auth-schemas.js";

const isAttempt = (value: unknown): value is OAuthAttempt =>
  typeof value === "object" && value !== null &&
  ["codeVerifier", "browserBinding", "nonce"].every((key) => typeof (value as Record<string, unknown>)[key] === "string");

// Google login attempts, stored as oauth:<state> → JSON. Redis holds the only copy, so the
// key's TTL is its lifetime: Redis deletes it when the attempt expires.
export class OAuthAttemptService implements OAuthAttemptStore {
  constructor(private readonly store: Redis, private readonly lifetime: number) {}

  private key(state: string) {
    return `oauth:${state}`;
  }

  // SET oauth:<state> <json> EX <lifetime> NX
  async save(state: string, attempt: OAuthAttempt) {
    const reply = await this.store.run((client) => client.set(this.key(state), JSON.stringify(attempt), {
      expiration: { type: "EX", value: this.lifetime },
      // Never overwrite: the state is 32 random bytes, so an existing key means a bug.
      condition: "NX",
    }));
    if (reply !== "OK") throw new Error("OAuth state already in use");
  }

  // GETDEL oauth:<state>: reads and deletes in one atomic command, so two callbacks
  // with the same state can never both receive the attempt.
  async take(state: string) {
    const value = await this.store.run((client) => client.getDel(this.key(state)));
    if (value === null) return null;
    try {
      // A value in another shape (e.g. written by an older version during a deploy) counts as missing.
      const attempt: unknown = JSON.parse(value);
      return isAttempt(attempt) ? attempt : null;
    } catch {
      return null;
    }
  }
}

export const oauthAttemptService = new OAuthAttemptService(redis, googleAuthConfig.attemptExpiresIn);

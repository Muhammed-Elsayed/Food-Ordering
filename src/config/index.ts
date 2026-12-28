import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

export const port = Number(process.env.PORT ?? 3000);

// Proxies (load balancers) in front of the API. Express then takes the client's IP from
// X-Forwarded-For, skipping that many entries from the right. Never more than the real
// number: clients could then set their own IP and escape the rate limits.
export const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a whole number: 0 when clients reach the API directly.");
}

// JWT_SECRET_KEY and OTP_SECRET_KEY: shorter values are rejected as if missing.
export const minSecretLength = 32;

export const databaseConfig = { url: process.env.DATABASE_URL };

export const redisConfig = { url: process.env.REDIS_URL };

export const googleAuthConfig = {
  clientId: process.env.OAUTH_CLIENT_ID,
  clientSecret: process.env.OAUTH_CLIENT_SECRET,
  redirectUri: process.env.OAUTH_REDIRECT_URI ?? `http://localhost:${port}/auth/google/callback`,
  // Seconds between /auth/google and its callback.
  attemptExpiresIn: 10 * 60,
};

// Lifetimes are in seconds.
export const jwtConfig = {
  secretKey: process.env.JWT_SECRET_KEY,
  accessTokenExpiresIn: 15 * 60,
};

// Each refresh rotates the token and restarts its lifetime.
export const sessionConfig = {
  refreshTokenExpiresIn: 24 * 60 * 60,
};

export const otpConfig = {
  secretKey: process.env.OTP_SECRET_KEY,
  // 8 digits: 100 million possible codes, so the few guesses the limits allow cannot find one.
  codeDigits: 8,
  codeExpiresIn: 10 * 60,
  maxAttempts: 5,
  resendCooldown: 60,
};

// What stops the server from starting (see index.ts), one message per problem.
export function configProblems() {
  const problems: string[] = [];
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push("PORT must be a number from 1 to 65535.");
  const secrets = { JWT_SECRET_KEY: jwtConfig.secretKey, OTP_SECRET_KEY: otpConfig.secretKey };
  for (const [name, value] of Object.entries(secrets)) {
    if (!value || value.length < minSecretLength) {
      problems.push(`${name} must be a random value of at least ${minSecretLength} characters.`);
    }
  }
  // Remove once utilities/email.ts sends real emails.
  if (process.env.NODE_ENV === "production") {
    problems.push("Email delivery is not set up: codes would only be printed to the logs. Add a provider in " +
      "src/utilities/email.ts before running with NODE_ENV=production.");
  }
  return problems;
}

// A sign-up can ask for new codes (resend) until it is this old; after that, register again.
// maxAttempts counts wrong codes per sign-up, across resends.
export const registrationConfig = {
  expiresIn: 60 * 60,
  maxResends: 3,
};

// The token issued after a correct reset code, used to set the new password.
export const passwordResetConfig = {
  tokenExpiresIn: 10 * 60,
};

// maxQuantity and maxNoteLength match the CHECK constraints on cart_items and orders.
export const cartConfig = {
  maxQuantity: 20,
  maxNoteLength: 200,
  maxLines: 30,
};

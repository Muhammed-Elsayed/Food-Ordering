import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { minSecretLength, otpConfig } from "../config/index.js";
import type { CodePurpose } from "../schemas/email-schemas.js";
import { WebError } from "./web-errors.js";

const secretKey = () => {
  if (!otpConfig.secretKey || otpConfig.secretKey.length < minSecretLength) {
    throw new WebError(503, "MissingConfigError",
      `Set OTP_SECRET_KEY in .env to a random value of at least ${minSecretLength} characters, then restart.`);
  }
  return otpConfig.secretKey;
};

export const createCode = () => randomInt(0, 10 ** otpConfig.codeDigits).toString().padStart(otpConfig.codeDigits, "0");

// A short code is easy to brute-force from a plain hash, so it is keyed with a server secret.
// Binding the purpose and the subject (the email for a password reset, the registration id for
// a sign-up) means a code works only for what it was sent for.
export const hashCode = (purpose: CodePurpose, subject: string, code: string) =>
  createHmac("sha256", secretKey()).update(`${purpose}:${subject}:${code}`).digest("hex");

export const codeMatches = (purpose: CodePurpose, subject: string, code: string, codeHash: string) =>
  timingSafeEqual(Buffer.from(hashCode(purpose, subject, code), "hex"), Buffer.from(codeHash, "hex"));

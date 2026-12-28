import { randomUUID } from "node:crypto";
import { otpConfig, registrationConfig } from "../config/index.js";
import type { PendingRegistration } from "../db/generated/prisma/client.js";
import { database, type Database } from "../db/index.js";
import type { CodeCheck, EmailSender } from "../schemas/email-schemas.js";
import type { NewPendingRegistration, ResendResult } from "../schemas/user-schemas.js";

// A code check; when the code is right, also the sign-up's details.
type RegistrationCheck = Exclude<CodeCheck, { status: "ok" }> | { status: "ok"; registration: PendingRegistration };
import { consoleEmailSender } from "../utilities/email.js";
import { codeMatches, createCode, hashCode } from "../utilities/otp.js";

const secondsFromNow = (seconds: number) => new Date(Date.now() + seconds * 1000);
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000);

// A new code for a sign-up: the email carries the code, the row only its HMAC (keyed to the
// row's id, so it can verify no other sign-up).
function newCode(id: string) {
  const code = createCode();
  return {
    code,
    fields: { codeHash: hashCode("register", id, code), codeSentAt: new Date(), expiresAt: secondsFromNow(otpConfig.codeExpiresIn) },
  };
}

// Password sign-ups waiting for their email code, one row per sign-up. Rows are never
// updated by another sign-up, so whoever holds a registrationId and its code gets exactly the
// details sent with it.
export class PendingRegistrationService {
  constructor(private readonly db: Database, private readonly email: EmailSender) {}

  // Stores the sign-up and emails its code. Returns the registrationId the client keeps.
  async start(registration: NewPendingRegistration) {
    const id = randomUUID();
    // Hashed before anything is stored, so a missing OTP secret stores nothing.
    const { code, fields } = newCode(id);
    // Sign-ups too old to finish, whoever started them, are dropped on every new sign-up, so
    // details of people who never finished do not pile up.
    await this.db.client.pendingRegistration.deleteMany({
      where: { createdAt: { lte: secondsAgo(registrationConfig.expiresIn) } },
    });
    const { createdAt } = await this.db.client.pendingRegistration.create({
      data: { id, ...registration, ...fields, createdAt: new Date() }, select: { createdAt: true },
    });
    await this.email.sendSignUpCode(registration.email, code, createdAt);
    return id;
  }

  // A sign-up that can still be finished, or null.
  private async findLive(id: string) {
    const row = await this.db.client.pendingRegistration.findUnique({ where: { id } });
    return row && row.createdAt > secondsAgo(registrationConfig.expiresIn) ? row : null;
  }

  // Emails a new code, at most once per cooldown and maxResends times per sign-up. Wrong-code
  // attempts carry over, so resending never buys more guesses.
  async resend(id: string): Promise<ResendResult> {
    const row = await this.findLive(id);
    if (!row) return { status: "missing" };
    const wait = otpConfig.resendCooldown - (Date.now() - row.codeSentAt.getTime()) / 1000;
    if (wait > 0) return { status: "wait", seconds: Math.ceil(wait) };
    if (row.resends >= registrationConfig.maxResends) return { status: "limit" };

    const { code, fields } = newCode(id);
    // Conditional on the code being replaced, so two parallel resends send one email.
    const { count } = await this.db.client.pendingRegistration.updateMany({
      where: { id, codeSentAt: row.codeSentAt, resends: { lt: registrationConfig.maxResends } },
      data: { ...fields, resends: { increment: 1 } },
    });
    if (count === 0) return { status: "wait", seconds: otpConfig.resendCooldown };
    await this.email.sendSignUpCode(row.email, code, row.createdAt);
    return { status: "sent", email: row.email };
  }

  async check(id: string, code: string): Promise<RegistrationCheck> {
    const row = await this.findLive(id);
    if (!row) return { status: "missing" };
    if (row.expiresAt.getTime() <= Date.now()) return { status: "expired" };

    // Counted before comparing, so parallel guesses cannot exceed the limit.
    const { count } = await this.db.client.pendingRegistration.updateMany({
      where: { id, attempts: { lt: otpConfig.maxAttempts } }, data: { attempts: { increment: 1 } },
    });
    if (count === 0) return { status: "locked" };
    if (!codeMatches("register", id, code, row.codeHash)) {
      return { status: "wrong", attemptsLeft: otpConfig.maxAttempts - row.attempts - 1 };
    }
    return { status: "ok", registration: row };
  }

  // Once one sign-up for an email is finished (or the email is taken), the others are void.
  async deleteAllForEmail(email: string) {
    await this.db.client.pendingRegistration.deleteMany({ where: { email } });
  }
}

export const pendingRegistrationService = new PendingRegistrationService(database, consoleEmailSender);

// Codes stored in email_codes. Sign-up codes are stored on their pending registration.
export type EmailCodePurpose = "password_reset";

// What a code is for; part of its HMAC, so a code for one purpose never works for another.
export type CodePurpose = "register" | EmailCodePurpose;

// Outcome of checking a code; "wrong" carries the attempts left for that code.
export type CodeCheck =
  | { status: "ok" }
  | { status: "missing" }
  | { status: "expired" }
  | { status: "locked" }
  | { status: "wrong"; attemptsLeft: number };

export interface EmailSender {
  sendSignUpCode(to: string, code: string, startedAt: Date): Promise<void>;
  sendPasswordResetCode(to: string, code: string): Promise<void>;
  sendGoogleAccountNotice(to: string): Promise<void>;
  sendPasswordChangedNotice(to: string): Promise<void>;
}

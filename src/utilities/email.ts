import type { EmailSender } from "../schemas/email-schemas.js";

// Customers are in Egypt for now.
const sentTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// Codes can be phished, so every code email says where it belongs and that we never ask for it.
const neverShare = "Food Ordering will never ask you for this code.";

// Development stand-in: prints emails instead of sending them. Replace with a real
// provider before launch.
export const consoleEmailSender: EmailSender = {
  async sendSignUpCode(to, code, startedAt) {
    console.log(`[email] To: ${to} | Your Food Ordering sign-up code is ${code}. It is for a sign-up started on ` +
      `${sentTime.format(startedAt)} (Cairo time). Only enter it on the screen where you signed up. ${neverShare} ` +
      "If you didn't sign up, ignore this email.");
  },
  async sendPasswordResetCode(to, code) {
    console.log(`[email] To: ${to} | Your Food Ordering password reset code is ${code}. ${neverShare} ` +
      "If you didn't ask to reset your password, ignore this email.");
  },
  async sendGoogleAccountNotice(to) {
    console.log(`[email] To: ${to} | You sign in to Food Ordering with Google. Use Continue with Google; there is no password to reset.`);
  },
  async sendPasswordChangedNotice(to) {
    console.log(`[email] To: ${to} | Your Food Ordering password was changed. If this wasn't you, reset it now.`);
  },
};

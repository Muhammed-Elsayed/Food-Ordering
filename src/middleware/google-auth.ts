import type { RequestHandler } from "express";
import { google, Auth } from "googleapis";
import { randomBytes } from "node:crypto";
import type {
  GoogleAuthConfig, OAuthAttempt, OAuthAttemptStore, VerifiedIdentityHandler,
} from "../schemas/google-auth-schemas.js";
import { WebError } from "../utilities/web-errors.js";

// Pending attempts live in the shared store (Redis), so the callback may reach any server.
export function createGoogleAuthHandlers(
  { clientId, clientSecret, redirectUri, attemptExpiresIn }: GoogleAuthConfig,
  onVerifiedIdentity: VerifiedIdentityHandler, attempts: OAuthAttemptStore,
) {
  const oidcScopes = ["openid", "email", "profile"];
  const oauth = new google.auth.OAuth2({
    clientId, clientSecret, redirectUri,
    transporterOptions: { timeout: 10_000, maxRedirects: 0 },
  });

  const cookieName = "oauth_browser";
  const cookieOptions = {
    httpOnly: true, sameSite: "lax" as const,
    secure: new URL(redirectUri).protocol === "https:", path: "/auth",
  };
  const authMiddleware: RequestHandler = (_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    if (!clientId || !clientSecret) {
      res.status(503).json({ message: "Set OAUTH_CLIENT_ID and OAUTH_CLIENT_SECRET in .env, then restart." });
      return;
    }
    next();
  };

  const startGoogleAuthorization: RequestHandler = async (_req, res, next) => {
    try {
      const { codeVerifier, codeChallenge } = await oauth.generateCodeVerifierAsync();
      const state = randomBytes(32).toString("base64url");
      const browserBinding = randomBytes(32).toString("base64url");
      // Binds the returned ID token to this attempt.
      const nonce = randomBytes(32).toString("base64url");
      await attempts.save(state, { codeVerifier, browserBinding, nonce });
      res.cookie(cookieName, browserBinding, { ...cookieOptions, maxAge: attemptExpiresIn * 1000 });
      res.redirect(oauth.generateAuthUrl({
        scope: oidcScopes, prompt: "select_account", state, nonce,
        code_challenge: codeChallenge, code_challenge_method: Auth.CodeChallengeMethod.S256,
      }));
    } catch (error) {
      // Redis unavailable or not configured: a 503 with a safe message.
      if (error instanceof WebError) {
        next(error);
        return;
      }
      res.status(500).json({ message: "Could not start authorization. Try again." });
    }
  };

  const handleGoogleCallback: RequestHandler = async (req, res, next) => {
    const state = typeof req.query.state === "string" ? req.query.state : undefined;
    let attempt: OAuthAttempt | null = null;
    try {
      // Taking the attempt also deletes it, so a callback can never be replayed, even a
      // rejected one below (the user then starts again).
      if (state) attempt = await attempts.take(state);
    } catch (error) {
      next(error);
      return;
    }
    const browserBinding = req.headers.cookie?.split(";")
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);

    // Expired attempts are already gone: Redis deletes each key when its TTL runs out.
    if (!attempt || browserBinding !== attempt.browserBinding) {
      res.status(400).json({ message: "Invalid or expired attempt. Start again at /auth/google." });
      return;
    }
    res.clearCookie(cookieName, cookieOptions);
    const code = typeof req.query.code === "string" ? req.query.code : undefined;
    if (req.query.error !== undefined || !code) {
      res.status(400).json({ message: "Google did not authorize the request or return a code." });
      return;
    }

    let identity: Auth.TokenPayload;
    try {
      const { tokens } = await oauth.getToken({ code, codeVerifier: attempt.codeVerifier });
      if (typeof tokens.access_token !== "string" || !tokens.access_token || tokens.token_type?.toLowerCase() !== "bearer" ||
          !tokens.expiry_date || !Number.isFinite(tokens.expiry_date) || tokens.expiry_date <= Date.now()) {
        throw new Error("Invalid token response");
      }
      if (typeof tokens.id_token !== "string" || !tokens.id_token) {
        throw new Error("Missing ID token");
      }
      // The library checks signature, issuer, expiry, and audience; the nonce is ours to check.
      try {
        const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
        const payload = ticket.getPayload();
        if (!payload || payload.nonce !== attempt.nonce ||
            typeof payload.sub !== "string" || !payload.sub.trim()) {
          throw new Error("Invalid identity or nonce");
        }
        identity = payload;
      } catch {
        res.status(401).json({ message: "Could not verify the Google identity. Start again at /auth/google." });
        return;
      }
    } catch {
      res.status(502).json({ message: "Token exchange failed. Check the client settings and start again at /auth/google." });
      return;
    }

    // Google's tokens are never returned or stored. Outside the try above, so app errors
    // (e.g. database) are not reported as Google failures.
    await onVerifiedIdentity(identity, res);
  };

  return { authMiddleware, startGoogleAuthorization, handleGoogleCallback };
}

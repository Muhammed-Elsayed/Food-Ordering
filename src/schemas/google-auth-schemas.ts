import type { Response } from "express";
import type { Auth } from "googleapis";

export interface GoogleAuthConfig {
  clientId?: string;
  clientSecret?: string;
  redirectUri: string;
  attemptExpiresIn: number;
}

// What the server remembers between /auth/google and its callback, keyed by state.
export interface OAuthAttempt {
  codeVerifier: string;
  browserBinding: string;
  nonce: string;
}

export interface OAuthAttemptStore {
  save(state: string, attempt: OAuthAttempt): Promise<void>;
  take(state: string): Promise<OAuthAttempt | null>;
}

export type VerifiedIdentityHandler = (identity: Auth.TokenPayload, res: Response) => Promise<void>;

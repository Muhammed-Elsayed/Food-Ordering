import type { RequestHandler } from "express";
import type { ParamsDictionary, Query } from "express-serve-static-core";
import { WebError } from "../utilities/web-errors.js";
import type { PublicUser } from "./user-schemas.js";

export type BodyParser<Input> = (body: unknown) => Input;

// Collects every invalid field so the client can show all problems at once. Works for a JSON
// body or a query string.
export function readInput(input: unknown) {
  const fields: Record<string, string> = {};
  const values = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const text = (key: string) => typeof values[key] === "string" ? values[key] : undefined;
  const throwIfInvalid = () => {
    if (Object.keys(fields).length) throw WebError.BadRequest("Some fields are invalid.", { fields });
  };
  return { values, fields, text, throwIfInvalid };
}

export interface PageQuery {
  page: number;
  limit: number;
}

const pageSize = { default: 20, max: 50 };
const maxPage = 10_000;

// ?page=&limit= for paginated lists: 20 per page by default, at most 50.
export function readPage({ values, fields, text }: ReturnType<typeof readInput>): PageQuery {
  const wholeNumber = (key: string, fallback: number, max: number) => {
    if (values[key] === undefined) return fallback;
    const raw = text(key)?.trim() ?? "";
    const value = /^[0-9]{1,6}$/.test(raw) ? Number(raw) : 0;
    if (value < 1 || value > max) fields[key] = `Use a whole number from 1 to ${max}.`;
    return value;
  };
  return { page: wholeNumber("page", 1, maxPage), limit: wholeNumber("limit", pageSize.default, pageSize.max) };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A UUID in canonical lowercase form, or null. PostgreSQL rejects other text in a uuid column.
export const readUuid = (value: unknown) => {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  return uuidPattern.test(normalized) ? normalized : null;
};

// Set by verifyToken.
export interface AuthenticatedLocals {
  user: PublicUser;
  sessionId: string;
}

// A handler mounted after validate(parser), and after verifyToken when Locals says so.
export type ValidatedHandler<Input, Locals extends object = object> =
  RequestHandler<ParamsDictionary, unknown, unknown, Query, { input: Input } & Locals>;

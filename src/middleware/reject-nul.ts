import type { RequestHandler } from "express";
import { WebError } from "../utilities/web-errors.js";

const hasNul = (value: unknown): boolean => {
  if (typeof value === "string") return value.includes("\0");
  return typeof value === "object" && value !== null && Object.values(value).some(hasNul);
};

// PostgreSQL text cannot hold NUL characters, so without this they would fail as a 500.
// Mount after express.json().
export const rejectNul: RequestHandler = (req, _res, next) => {
  if (/%00/.test(req.url) || hasNul(req.body)) throw WebError.BadRequest("The request contains an invalid character.");
  next();
};

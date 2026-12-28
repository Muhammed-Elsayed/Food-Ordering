import cors from "cors";
import express from "express";
import { googleAuthConfig, trustProxyHops } from "./config/index.js";
import { errorHandler } from "./middleware/error-handler.js";
import { rejectNul } from "./middleware/reject-nul.js";
import MainRoutes from "./routes/index.js";

export function createApp() {
  const app = express();
  // false rather than 0: express-rate-limit logs an error when a proxy's X-Forwarded-For arrives
  // while this is false, which is how a forgotten TRUST_PROXY_HOPS shows up.
  app.set("trust proxy", trustProxyHops || false);
  app.disable("x-powered-by");
  const mainRoutes = new MainRoutes({ googleAuth: googleAuthConfig });

  // Allows every origin for now. Restrict to the frontend's origin before launch.
  app.use(cors());
  app.use(express.json({ limit: "10kb" }));
  app.use(rejectNul);
  app.use(mainRoutes.router);
  app.use(errorHandler);

  return app;
}

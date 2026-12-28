import { createApp } from "./app.js";
import { configProblems, port } from "./config/index.js";
import { database } from "./db/index.js";
import { redis } from "./db/redis.js";

async function start() {
  // Refuse to start instead of looking healthy while every login fails.
  const problems = configProblems();
  if (problems.length) {
    console.error(["Cannot start. Fix these settings:", ...problems].join("\n- "));
    process.exitCode = 1;
    return;
  }

  const app = createApp();
  try {
    await database.connect();
  } catch {
    console.error("Could not connect to PostgreSQL. Start the database and check DATABASE_URL.");
    await database.disconnect();
    process.exitCode = 1;
    return;
  }

  // Not awaited: the API starts even while Redis is down (only Google login needs it).
  redis.connect();
  const disconnect = () => {
    void database.disconnect();
    void redis.disconnect();
  };
  // Express also calls this when listening fails, for example because the port is in use.
  const server = app.listen(port, (error) => {
    if (error) {
      console.error(`Could not listen on port ${port}: ${error.message}`);
      process.exitCode = 1;
      disconnect();
      return;
    }
    console.log(`Server listening on http://localhost:${port}`);
  });
  const shutdown = () => server.close(disconnect);
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void start();

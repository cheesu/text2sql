import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { schemaRoutes } from "./routes/schema.js";
import { queryRoutes } from "./routes/query.js";

const server = Fastify({ logger: true });

await server.register(cors, { origin: true });
await server.register(schemaRoutes);
await server.register(queryRoutes);

server.get("/health", async () => {
  return { status: "ok", timestamp: new Date().toISOString() };
});

const port = Number(process.env.PORT) || 3001;

try {
  await server.listen({ port, host: "0.0.0.0" });
  server.log.info(`Server listening on port ${port}`);
} catch (err) {
  server.log.error(err);
  process.exit(1);
}

export { server };

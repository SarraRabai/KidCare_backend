import Fastify from "fastify";
import app from "./app.js";

const server = Fastify({
  logger: true
});

async function start() {
  await server.register(app);

  await server.listen({
    host: "0.0.0.0",
    port: Number(process.env.PORT) || 3000
  });
}

start().catch((err) => {
  server.log.error(err);
  process.exit(1);
});
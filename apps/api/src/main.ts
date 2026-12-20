import type { Server } from "node:http";
import { createApplication } from "./application.ts";
const app = await createApplication();
// Keep the advertised idle window short, but give clients preparing
// large photos a grace period before a reused TCP socket is destroyed.
// Only the standalone server owns its sockets. Hosted functions do not.
const server: Server = app.getHttpServer();
server.keepAliveTimeoutBuffer = 5_000;
await app.listen(
  Number(process.env.PORT ?? process.env.API_PORT ?? 4210),
  process.env.HOST ?? "0.0.0.0",
);

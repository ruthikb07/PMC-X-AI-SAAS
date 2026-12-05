import { createApplication } from "./application.ts";
const app = await createApplication();
await app.listen(
  Number(process.env.API_PORT ?? 4210),
  process.env.API_LISTEN ?? "127.0.0.1",
);

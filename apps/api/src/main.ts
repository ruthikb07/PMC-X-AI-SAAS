import { createApplication } from "./application.ts";
const app = await createApplication();
await app.listen(
  Number(process.env.PORT ?? process.env.API_PORT ?? 4210),
  process.env.HOST ?? "0.0.0.0",
);

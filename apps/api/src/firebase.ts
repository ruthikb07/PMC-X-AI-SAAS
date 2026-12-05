import { onRequest } from "firebase-functions/v2/https";
import type { NestExpressApplication } from "@nestjs/platform-express";
let initializing: Promise<NestExpressApplication> | undefined;
export const construction = onRequest(
  { region: "us-central1", memory: "1GiB", timeoutSeconds: 60 },
  async (req, res) => {
    initializing ??= import("./application.ts")
      .then((m) => m.createApplication())
      .catch((e) => {
        initializing = undefined;
        throw e;
      });
    const app = await initializing;
    app.getHttpAdapter().getInstance()(req, res);
  },
);

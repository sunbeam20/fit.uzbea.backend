import { env } from "./config/env";
import app from "./app";

// Local server (skipped on Vercel serverless, which imports the app below).
if (!env.VERCEL) {
  app.listen(env.PORT, env.HOST, () => {
    console.log(`Server running on http://${env.HOST}:${env.PORT}`);
  });
}

export default app;

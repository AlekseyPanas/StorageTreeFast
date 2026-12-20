/** One-time Google sign in: npm run google:login */
import { loadConfig } from "../config.ts";
import { runLoginFlow } from "../storage/google/googleAuth.ts";
import { runScript } from "./scriptSupport.ts";

runScript(async () => {
  await runLoginFlow(loadConfig().google);
  console.log("Next: npm run google:setup");
});

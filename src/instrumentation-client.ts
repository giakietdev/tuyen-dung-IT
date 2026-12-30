import { initBotId } from "botid/client/core";
import { BOTID_PROTECTED_ROUTES } from "@/lib/botid-config";

// Vercel Edge auto-routes BotID challenge scripts only on Vercel deployments.
// Guarding client initialization keeps non-Vercel production builds (local `next start`,
// CI Playwright E2E, Docker) from failing on `/149e9513-.../c.js` 404s.
if (process.env.NEXT_PUBLIC_VERCEL_RUNTIME === "1") {
  initBotId({
    protect: [...BOTID_PROTECTED_ROUTES],
  });
}

import { initBotId } from "botid/client/core";
import { BOTID_PROTECTED_ROUTES } from "@/lib/botid-config";

initBotId({
  protect: [...BOTID_PROTECTED_ROUTES],
});

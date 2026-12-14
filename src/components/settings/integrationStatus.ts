import { ggDealsRegionForCountry } from "../../lib/ggDeals";
import type { AppSettings } from "../../lib/types";

export const localPreview = import.meta.env.VITE_LOCAL_PREVIEW === "1";

export function ggDealsStatus(settings: Pick<AppSettings, "ggDealsEnabled" | "ggDealsApiKey" | "storeCountryCode">) {
  if (!settings.ggDealsEnabled) return "settings.integration.disabled";
  if (!ggDealsRegionForCountry(settings.storeCountryCode)) return "settings.integration.region";
  if (!settings.ggDealsApiKey.trim()) return "settings.integration.keyRequired";
  return "settings.integration.enabled";
}

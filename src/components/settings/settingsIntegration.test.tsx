import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { rankSettingsSearchSections } from "../../lib/settingsSearch";
import en from "../../lib/translations/en.json";
import itCatalog from "../../lib/translations/it.json";
import { settingsSearchSections } from "./settingsSearchSections";
import { ggDealsStatus, localPreview } from "./integrationStatus";
import { findIntegrationGames, LibraryLinks } from "./LibraryIntegrations";
import { AppearanceTab } from "./AppearanceSettingsTab";
import { PerformanceSettingsSection } from "./PerformanceSettingsSection";
import { BackgroundSettingsSection } from "./GeneralSettingsSections";
import { AboutSettingsSections } from "./AboutSettingsSections";
import { IntegrationsSettingsSection } from "./IntegrationsSettingsSection";

describe("Settings destinations", () => {
  const english = settingsSearchSections((key) => en[key]);
  const italian = settingsSearchSections((key) => itCatalog[key]);
  it.each([
    ["socks5 proxy", "proxy"], ["apii key", "api"], ["empty lists", "visibility"],
    ["webook token", "automation"], ["depresurizer profile", "maintenance"],
    ["toolbar", "toolbar"], ["GG.deals API", "ggdeals"], ["SteamGridDB", "sources"],
    ["ProtonDB", "sources"], ["HLTB", "sources"], ["MCP", "mcp"], ["Playnite", "libraryTools"],
    ["changelog", "changelog"],
  ])("opens %s at %s", (term, id) => {
    expect(rankSettingsSearchSections(term, english)[0]?.id).toBe(id);
  });
  it.each([
    ["barra strumenti", "toolbar"], ["permessi agente", "mcp"], ["chiave API GG.deals", "ggdeals"],
    ["compatibilita linux", "sources"], ["salvataggi", "libraryTools"], ["lingua", "language"],
  ])("finds %s in Italian", (term, id) => {
    expect(rankSettingsSearchSections(term, italian)[0]?.id).toBe(id);
  });
  it("expands the chosen appearance section without exposing other sections", () => {
    const html = renderToStaticMarkup(<AppearanceTab reveal="visibility" isSectionVisible={(id) => id === "visibility"} />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain(en["appearance.hideCollectionOnly"]);
    expect(html).not.toContain(en["appearance.accentColor"]);
  });
  it("can land on the proxy controls without scrolling past download speed", () => {
    const html = renderToStaticMarkup(<PerformanceSettingsSection showProxy showSpeed={false} />);
    expect(html).toContain(en["settings.proxyRouting"]);
    expect(html).not.toContain(en["settings.hltbConcurrency"]);
  });
  it("can reach every section by its displayed name", () => {
    for (const index of [english, italian]) {
      for (const section of index) {
        expect(rankSettingsSearchSections(section.label, index)[0].id, section.label).toBe(section.id);
      }
    }
  });
});

describe("Game integrations", () => {
  const games = Array.from({ length: 10 }, (_, n) => ({
    appid: n + 1, name: n === 9 ? "Café" : "Café " + n,
    playtime_forever: 0, img_icon_url: null, rtime_last_played: 0,
  }));
  it("keeps an exact title and App ID reachable beyond the first six", () => {
    expect(findIntegrationGames(games, "cafe")).toHaveLength(6);
    expect(findIntegrationGames(games, "cafe")[0].appid).toBe(10);
    expect(findIntegrationGames(games, "10")[0].name).toBe("Café");
    expect(findIntegrationGames(games, "unknown")).toEqual([]);
  });
  it("checks the saved GG.deals key and Store market before reporting enabled", () => {
    const enabled = { ggDealsEnabled: true, ggDealsApiKey: "test", storeCountryCode: "IT" };
    expect(ggDealsStatus(enabled)).toBe("settings.integration.enabled");
    expect(ggDealsStatus({ ...enabled, ggDealsApiKey: " " })).toBe("settings.integration.keyRequired");
    expect(ggDealsStatus({ ...enabled, storeCountryCode: "JP" })).toBe("settings.integration.region");
    expect(ggDealsStatus({ ...enabled, ggDealsEnabled: false })).toBe("settings.integration.disabled");
  });
  it("exposes local tools without starting an import", () => {
    const html = renderToStaticMarkup(<LibraryLinks onClose={() => {}} />);
    for (const key of ["transfer", "catalog", "doctor", "saves"] as const) {
      expect(html).toContain(en[`library.${key}`]);
    }
  });
  it.runIf(localPreview)("keeps the updater and missing adapter out of the local preview", () => {
    const background = renderToStaticMarkup(<BackgroundSettingsSection />);
    expect(background).toContain(en["settings.preview.autostart"]);
    expect(background).toMatch(/aria-checked="false" aria-disabled="true" disabled/);
    const about = renderToStaticMarkup(<AboutSettingsSections isSectionVisible={(id) => id === "updates"} onReset={() => {}} />);
    expect(about).toContain(en["settings.preview.updates"]);
    expect(about).not.toContain(en["settings.updates.check"]);
    expect(about).not.toContain(en["settings.updates.autoCheck"]);
    const mcp = renderToStaticMarkup(<IntegrationsSettingsSection showSam={false} showGgDeals={false}
      showMcp showSources={false} showLibraryTools={false} onSaved={() => {}} onNavigate={() => {}} onClose={() => {}} />);
    expect(mcp).toContain(en["settings.preview.mcp"]);
    expect(mcp).not.toContain(en["settings.mcp.enabled"]);
  });
});

import { useEffect, useState, type ReactNode } from "react";
import { Books, CaretRight, CheckCircle, MinusCircle, Robot, Tag, Trophy } from "@phosphor-icons/react";
import { getStartupContext } from "../../lib/tauri";
import { useT } from "../../lib/i18n";
import { useSettingsStore } from "../../stores/settingsStore";
import { ToggleRow } from "./SettingsControls";
import { GgDealsSettingsSection } from "./GgDealsSettingsSection";
import { McpSettingsSection } from "./McpSettingsSection";

import { gameSourcesTitle } from "./settingsSearchSections";
import { GameSources, LibraryLinks } from "./LibraryIntegrations";
import { ggDealsStatus, localPreview } from "./integrationStatus";

type IntegrationId = "sam" | "ggdeals" | "mcp" | "sources";

export function IntegrationsSettingsSection({
  showSources,
  showLibraryTools,
  onNavigate,
  onClose,
  showSam,
  showGgDeals,
  showMcp,
  onSaved,
}: {
  showSources: boolean;
  showLibraryTools: boolean;
  onNavigate: (section: string) => void;
  onClose: () => void;
  showSam: boolean;
  showGgDeals: boolean;
  showMcp: boolean;
  onSaved: (message: string) => void;
}) {
  const t = useT();
  const settings = useSettingsStore();
  const [portable, setPortable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!showMcp || localPreview) return;
    let cancelled = false;
    getStartupContext().then((context) => {
      if (!cancelled) setPortable(context.updaterKind === "windows-portable");
    }).catch(() => {
      if (!cancelled) setPortable(null);
    });
    return () => { cancelled = true; };
  }, [showMcp]);
  const mcpUnavailable = localPreview || portable !== false;
  const ggStatus = ggDealsStatus(settings);
  const visibleIntegrations: IntegrationId[] = [
    ...(showSam ? ["sam" as const] : []),
    ...(showGgDeals ? ["ggdeals" as const] : []),
    ...(showSources ? ["sources" as const] : []),
    ...(showMcp ? ["mcp" as const] : []),
  ];
  const onlyVisible = visibleIntegrations.length === 1 ? visibleIntegrations[0] : null;
  const [openIntegration, setOpenIntegration] = useState<IntegrationId | null>(
    onlyVisible ?? visibleIntegrations[0] ?? null
  );

  useEffect(() => {
    if (onlyVisible) setOpenIntegration(onlyVisible);
  }, [onlyVisible]);

  const samEnabled =
    settings.steamToolsEnabled && settings.steamToolsAchievementWritesEnabled;

  if (!visibleIntegrations.length) return showLibraryTools ? <LibraryLinks onClose={onClose} /> : null;
  return (
    <section className="space-y-3" aria-labelledby="integrations-heading">
      <h3 id="integrations-heading" className="text-sm font-semibold text-repressurizer-text">
        {t("settings.integrations")}
      </h3>

      <div className="overflow-hidden rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg">
        {showSam && (
          <IntegrationAccordion
            id="sam"
            icon={<Trophy size={17} weight="duotone" />}
            title={t("settings.integration.sam")}
            description={t("steamTools.sam.desc")}
            status={samEnabled ? t("settings.integration.enabled") : t("settings.integration.disabled")}
            enabled={samEnabled}
            open={openIntegration === "sam"}
            onToggle={() =>
              setOpenIntegration((current) => (current === "sam" ? null : "sam"))
            }
          >
            <ToggleRow
              icon={<Trophy size={15} weight="duotone" />}
              label={t("settings.steamTools.achievementWrites")}
              description={t("settings.steamTools.achievementWrites.desc")}
              checked={samEnabled}
              onChange={(value) =>
                settings.setSettings({
                  steamToolsEnabled: value,
                  steamToolsAchievementWritesEnabled: value,
                })
              }
            />
            <p className="mt-3 text-xs leading-relaxed text-repressurizer-text-faint">
              {t("settings.integrations.sam.note")}
            </p>
          </IntegrationAccordion>
        )}

        {showGgDeals && (
          <IntegrationAccordion
            id="ggdeals"
            icon={<Tag size={17} weight="duotone" />}
            title={t("settings.integration.ggDeals")}
            description={openIntegration === "ggdeals" ? "" : t("settings.ggDeals.enabled.desc")}
            status={t(ggStatus)}
            enabled={ggStatus === "settings.integration.enabled"}
            open={openIntegration === "ggdeals"}
            onToggle={() =>
              setOpenIntegration((current) =>
                current === "ggdeals" ? null : "ggdeals"
              )
            }
          >
            <GgDealsSettingsSection onCountry={() => onNavigate("currency")} onSaved={onSaved} showHeading={false} />
          </IntegrationAccordion>
        )}

        {showSources && (
          <IntegrationAccordion
            id="sources"
            icon={<Books size={17} weight="duotone" />}
            title={gameSourcesTitle}
            description={t("settings.integration.sources")}
            open={openIntegration === "sources"}
            onToggle={() => setOpenIntegration((current) => current === "sources" ? null : "sources")}
          >
            <GameSources onNavigate={onNavigate} />
          </IntegrationAccordion>
        )}

        {showMcp && (
          <IntegrationAccordion
            id="mcp"
            icon={<Robot size={17} weight="duotone" />}
            title={t("settings.integration.mcp")}
            description={t("settings.mcp.desc")}
            status={mcpUnavailable ? t("settings.integration.unavailable") :
              settings.mcpEnabled || settings.apiEnabled
                ? t("settings.integration.enabled")
                : t("settings.integration.disabled")
            }
            enabled={!mcpUnavailable && (settings.mcpEnabled || settings.apiEnabled)}
            open={openIntegration === "mcp"}
            onToggle={() =>
              setOpenIntegration((current) => (current === "mcp" ? null : "mcp"))
            }
          >
            {mcpUnavailable ? (
              <p data-testid="mcp-portable-note" role="note" className="text-xs leading-relaxed text-repressurizer-text-muted">
                {localPreview ? t("settings.preview.mcp") : portable ? t("settings.mcp.portableNote") : t("settings.integration.unavailable")}
              </p>
            ) : <McpSettingsSection />}
          </IntegrationAccordion>
        )}
      </div>
      {showLibraryTools && <LibraryLinks onClose={onClose} />}
    </section>
  );
}

function IntegrationAccordion({
  id,
  icon,
  title,
  description,
  status,
  enabled,
  open,
  onToggle,
  children,
}: {
  id: IntegrationId;
  icon: ReactNode;
  title: string;
  description: string;
  status?: string;
  enabled?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const contentId = `integration-${id}-content`;
  return (
    <div className="border-b border-repressurizer-border-subtle last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={onToggle}
        className="focus-ring flex w-full flex-wrap items-center gap-2 px-3 py-3 text-left transition-colors hover:bg-repressurizer-surface/45"
      >
        <CaretRight
          size={14}
          weight="bold"
          className={`shrink-0 text-repressurizer-text-faint transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className="text-repressurizer-accent">{icon}</span>
        <span className="min-w-32 flex-1">
          <span className="block text-sm font-medium text-repressurizer-text">{title}</span>
          {description && <span className="mt-0.5 block text-xs leading-relaxed text-repressurizer-text-muted">
            {description}
          </span>}
        </span>
        {status && <span
          aria-label={`${title}: ${status}`}
          className={`ml-auto inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
            enabled
              ? "border-repressurizer-success/40 bg-repressurizer-success/10 text-repressurizer-success"
              : "border-repressurizer-border bg-repressurizer-surface/80 text-repressurizer-text-muted"
          }`}
        >
          {enabled ? (
            <CheckCircle size={13} weight="fill" aria-hidden="true" />
          ) : (
            <MinusCircle size={13} weight="fill" aria-hidden="true" />
          )}
          <span>{status}</span>
        </span>}
      </button>
      {open && (
        <div
          id={contentId}
          className="border-t border-repressurizer-border-subtle bg-repressurizer-surface/25 px-4 py-4"
        >
          {children}
        </div>
      )}
    </div>
  );
}

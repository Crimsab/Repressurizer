import type { ReactNode } from "react";
import { Warning } from "@phosphor-icons/react";

/** Scrolls a step's content above a fixed action bar. Errors sit in the bar, so they are visible at any scroll position. */
export function StepLayout({ error, footer, children }: {
  error: string;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto p-6">{children}</div>
      <footer className="shrink-0 space-y-3 border-t border-repressurizer-border py-3 pl-6 pr-10">
        {error && (
          <div role="alert" className="flex max-h-24 items-start gap-2 overflow-auto rounded-xl border border-repressurizer-danger/20 bg-repressurizer-danger/8 p-3 text-sm text-repressurizer-danger">
            <Warning size={16} weight="fill" className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}
        {footer}
      </footer>
    </>
  );
}

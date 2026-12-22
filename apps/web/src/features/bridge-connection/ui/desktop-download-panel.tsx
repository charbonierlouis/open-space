import { DESKTOP_DOWNLOAD_URLS } from "../infrastructure/desktop-downloads.config";
import { ClaudeLoginPanel } from "./claude-login-panel";
import { desktopDownloadButtons } from "./download-screen-view";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * Fenêtre « Reliez votre ordinateur » (#201) : télécharger la dernière version de l'application de
 * bureau. Une fois installée et ouverte, elle relie l'ordinateur toute seule.
 */
export function DesktopDownloadPanel({ onLater }: { onLater: () => void }) {
  return (
    <div className="flex flex-col gap-4 text-ink">
      <ClaudeLoginPanel />
      <ul className="flex flex-col gap-3">
        {desktopDownloadButtons(DESKTOP_DOWNLOAD_URLS).map((button) => (
          <li key={button.href}>
            <a
              href={button.href}
              className={`flex min-h-12 items-center justify-center rounded-2xl bg-accent px-5 text-base font-bold text-on-accent hover:bg-accent-hover ${focusRing}`}
            >
              {button.label}
            </a>
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink">
        Installez l&apos;application puis ouvrez-la : elle vous ramène ici, relié.
      </p>
      <button
        type="button"
        onClick={onLater}
        className={`min-h-11 self-end rounded-2xl border border-line px-5 text-sm font-semibold ${focusRing}`}
      >
        Plus tard
      </button>
    </div>
  );
}

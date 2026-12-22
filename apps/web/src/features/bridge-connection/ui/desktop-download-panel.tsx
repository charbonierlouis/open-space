import { BUTTON } from "@/shared/ui/button";
import { CARD } from "@/shared/ui/surface";
import { DESKTOP_DOWNLOAD_URLS } from "../infrastructure/desktop-downloads.config";
import { ClaudeLoginPanel } from "./claude-login-panel";
import { desktopDownloadGroups } from "./download-screen-view";

/**
 * Fenêtre « Reliez votre ordinateur » (#201) : télécharger la dernière version de l'application de
 * bureau. Une fois installée et ouverte, elle relie l'ordinateur toute seule.
 */
export function DesktopDownloadPanel({ onLater }: { onLater: () => void }) {
  return (
    <div className="flex flex-col gap-4 text-ink">
      <ClaudeLoginPanel />
      <ul className="flex flex-col gap-2">
        {desktopDownloadGroups(DESKTOP_DOWNLOAD_URLS).map((group, index) => (
          <li key={group.name} className={`flex flex-col gap-2 ${CARD}`}>
            <h3 className="text-base font-bold">{group.name}</h3>
            <div className="flex flex-wrap justify-end gap-2">
              {group.buttons.map((button) => (
                <a
                  key={button.href}
                  href={button.href}
                  className={`max-sm:w-full ${index === 0 ? `${BUTTON.primary} hover:bg-accent-hover` : `${BUTTON.secondary} hover:bg-line`}`}
                >
                  {button.label}
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        Installez l&apos;application puis ouvrez-la : elle vous ramène ici, relié.
      </p>
      <button type="button" onClick={onLater} className={`self-end ${BUTTON.secondary}`}>
        Plus tard
      </button>
    </div>
  );
}

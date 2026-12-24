import { BUTTON } from "@/shared/ui/button";
import { CARD } from "@/shared/ui/surface";
import type { DeviceKind } from "../domain/desktop-download";
import { DESKTOP_DOWNLOAD_URLS } from "../infrastructure/desktop-downloads.config";
import { ClaudeLoginPanel } from "./claude-login-panel";
import { desktopDownloadGroups } from "./download-screen-view";
import { PairingCodeForm } from "./pairing-code-form";
import { PAIRING_TEXT } from "./pairing-code-view";

/**
 * Fenêtre « Reliez votre ordinateur » : télécharger l'application de bureau (#201) ou saisir le code
 * qu'elle affiche (#252). Sur mobile, ni l'un ni l'autre : la liaison se fait depuis l'ordinateur.
 */
export function DesktopDownloadPanel({
  device,
  onLater,
}: {
  device: DeviceKind;
  onLater: () => void;
}) {
  if (device !== "computer") {
    return (
      <div className="flex flex-col gap-4 text-ink">
        <p role="status" className="text-base font-semibold">
          {device === "mobile" ? PAIRING_TEXT.mobile : PAIRING_TEXT.detecting}
        </p>
        <button type="button" onClick={onLater} className={`self-end ${BUTTON.secondary}`}>
          {PAIRING_TEXT.later}
        </button>
      </div>
    );
  }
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
        Installez l&apos;application puis ouvrez-la : elle vous ramène ici, relié. Sinon, saisissez
        le code qu&apos;elle affiche.
      </p>
      <PairingCodeForm onLater={onLater} />
    </div>
  );
}

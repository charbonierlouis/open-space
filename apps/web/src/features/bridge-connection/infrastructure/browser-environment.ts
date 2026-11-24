/** Safari (et non un navigateur qui s'en réclame dans son user-agent) ? */
export function isSafariUserAgent(userAgent: string): boolean {
  return (
    /Safari\//.test(userAgent) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|Android/.test(userAgent)
  );
}

export function isSafari(): boolean {
  return typeof navigator !== "undefined" && isSafariUserAgent(navigator.userAgent);
}

/** Origine de la page (`http://localhost:3000`), `null` hors navigateur. */
export function currentOrigin(): string | null {
  return typeof window === "undefined" ? null : window.location.origin;
}

/** Protocole de la page (`https:`), `null` hors navigateur. */
export function currentProtocol(): string | null {
  return typeof window === "undefined" ? null : window.location.protocol;
}

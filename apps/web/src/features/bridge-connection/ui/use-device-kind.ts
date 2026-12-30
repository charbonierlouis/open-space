"use client";

import { useEffect, useState } from "react";
import { deviceKind, type DeviceKind, type DownloadOffer } from "../domain/desktop-download";
import { composeDownloadApp } from "./compose-download-app";

/** Mobile ou ordinateur, lu dans le navigateur après l'hydratation. */
export function useDeviceKind(): DeviceKind {
  const [services] = useState(composeDownloadApp);
  const [offer, setOffer] = useState<DownloadOffer | null>(null);

  useEffect(() => {
    let active = true;
    void services.chooseDesktopDownload.execute().then((next) => {
      if (active) setOffer(next);
    });
    return () => {
      active = false;
    };
  }, [services]);

  return deviceKind(offer);
}

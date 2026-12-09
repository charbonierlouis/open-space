import { describe, expect, it } from "vitest";
import {
  DESKTOP_SYSTEMS,
  detectPlatform,
  downloadOffer,
  parseDesktopSystem,
  selectAsset,
  type PlatformSignals,
} from "./desktop-download";

const MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const signals = (extra: Partial<PlatformSignals> & { userAgent: string }): PlatformSignals => extra;

describe("detectPlatform : système de l'utilisateur", () => {
  it("reconnaît Windows", () => {
    expect(detectPlatform(signals({ userAgent: WINDOWS_UA }))).toBe("windows");
  });

  it("reconnaît Linux", () => {
    expect(detectPlatform(signals({ userAgent: LINUX_UA }))).toBe("linux");
  });

  it("propose Apple Silicon par défaut sur Mac quand l'architecture est inconnue", () => {
    expect(detectPlatform(signals({ userAgent: MAC_UA }))).toBe("mac-arm64");
  });

  it("utilise l'architecture annoncée par le navigateur sur Mac", () => {
    expect(detectPlatform(signals({ userAgent: MAC_UA, architecture: "x86" }))).toBe("mac-x64");
    expect(detectPlatform(signals({ userAgent: MAC_UA, architecture: "arm" }))).toBe("mac-arm64");
  });

  it("ignore l'architecture hors Mac (un seul installeur par système)", () => {
    expect(detectPlatform(signals({ userAgent: WINDOWS_UA, architecture: "arm" }))).toBe("windows");
  });

  it("reconnaît un mobile : Android avant Linux, iPhone avant Mac", () => {
    expect(detectPlatform(signals({ userAgent: ANDROID_UA }))).toBe("mobile");
    expect(detectPlatform(signals({ userAgent: IPHONE_UA }))).toBe("mobile");
  });

  it("reconnaît un iPad qui se présente comme un Mac (écran tactile)", () => {
    expect(detectPlatform(signals({ userAgent: MAC_UA, maxTouchPoints: 5 }))).toBe("mobile");
  });

  it("renvoie « unknown » pour un système inconnu", () => {
    expect(detectPlatform(signals({ userAgent: "Mozilla/5.0 (CrOS x86_64 14541.0.0)" }))).toBe(
      "unknown",
    );
    expect(detectPlatform(signals({ userAgent: "" }))).toBe("unknown");
  });
});

describe("downloadOffer : téléchargement principal et autres systèmes", () => {
  it("met le système détecté en principal et les trois autres en secondaire", () => {
    expect(downloadOffer("windows")).toEqual({
      kind: "download",
      primary: "windows",
      others: ["mac-arm64", "mac-x64", "linux"],
    });
    expect(downloadOffer("mac-x64")).toEqual({
      kind: "download",
      primary: "mac-x64",
      others: ["mac-arm64", "windows", "linux"],
    });
  });

  it("n'impose aucun système quand il est inconnu : tous sont proposés", () => {
    expect(downloadOffer("unknown")).toEqual({ kind: "choose", options: [...DESKTOP_SYSTEMS] });
  });

  it("ne propose aucun téléchargement sur mobile", () => {
    expect(downloadOffer("mobile")).toEqual({ kind: "mobile" });
  });
});

describe("parseDesktopSystem : liste fermée", () => {
  it("accepte les quatre systèmes", () => {
    for (const system of DESKTOP_SYSTEMS) expect(parseDesktopSystem(system)).toBe(system);
  });

  it("refuse tout le reste", () => {
    for (const value of ["", "MAC-ARM64", "mac", "../etc", "windows ", null, undefined]) {
      expect(parseDesktopSystem(value)).toBeNull();
    }
  });
});

describe("selectAsset : choix de l'installeur dans une Release", () => {
  const assets = [
    { name: "Open-Space-1.2.0-mac-arm64.dmg.blockmap", url: "https://x/arm.blockmap" },
    { name: "Open-Space-1.2.0-mac-arm64.dmg", url: "https://x/arm.dmg" },
    { name: "Open-Space-1.2.0-mac-arm64.zip", url: "https://x/arm.zip" },
    { name: "Open-Space-1.2.0-mac-x64.dmg", url: "https://x/x64.dmg" },
  ];

  it("renvoie le premier fichier dont le nom correspond au motif", () => {
    expect(selectAsset(assets, /-mac-arm64\.dmg$/)?.url).toBe("https://x/arm.dmg");
    expect(selectAsset(assets, /-mac-x64\.dmg$/)?.url).toBe("https://x/x64.dmg");
  });

  it("renvoie null quand aucun fichier ne correspond", () => {
    expect(selectAsset(assets, /\.exe$/)).toBeNull();
    expect(selectAsset([], /\.dmg$/)).toBeNull();
  });
});

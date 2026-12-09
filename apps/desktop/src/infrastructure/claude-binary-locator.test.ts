import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeBinaryCandidates,
  locateClaudeBinary,
  packagedClaudeBinaryPath,
  resolveClaudeBinary,
} from "./claude-binary-locator";

describe("claudeBinaryCandidates : paquets du binaire Claude livrés avec le SDK", () => {
  it.each([
    ["darwin", "arm64", ["@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"]],
    ["win32", "x64", ["@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe"]],
    [
      "linux",
      "x64",
      [
        "@anthropic-ai/claude-agent-sdk-linux-x64/claude",
        "@anthropic-ai/claude-agent-sdk-linux-x64-musl/claude",
      ],
    ],
  ])("%s %s", (platform, arch, expected) => {
    expect(claudeBinaryCandidates(platform, arch)).toEqual(expected);
  });
});

describe("locateClaudeBinary", () => {
  it("renvoie le premier candidat que le résolveur trouve", () => {
    const resolve = (id: string) => {
      if (id.includes("musl")) return "/sdk/musl/claude";
      throw new Error("introuvable");
    };
    expect(locateClaudeBinary("linux", "x64", resolve)).toBe("/sdk/musl/claude");
  });

  it("renvoie null quand aucun paquet n'est installé", () => {
    expect(
      locateClaudeBinary("darwin", "arm64", () => {
        throw new Error("introuvable");
      }),
    ).toBeNull();
  });
});

describe("packagedClaudeBinaryPath : binaire embarqué dans l'app empaquetée (#81)", () => {
  it("dans resources/claude, hors de l'archive asar", () => {
    expect(packagedClaudeBinaryPath("/opt/Open Space/resources", "linux")).toBe(
      path.join("/opt/Open Space/resources", "claude", "claude"),
    );
    expect(
      packagedClaudeBinaryPath("/Applications/Open Space.app/Contents/Resources", "darwin"),
    ).toBe(path.join("/Applications/Open Space.app/Contents/Resources", "claude", "claude"));
    expect(packagedClaudeBinaryPath("C:\\Open Space\\resources", "win32")).toBe(
      path.join("C:\\Open Space\\resources", "claude", "claude.exe"),
    );
  });
});

describe("resolveClaudeBinary : empaqueté ou en développement (#81)", () => {
  const sdk = (id: string) => `/repo/node_modules/${id}`;

  it("empaqueté : le binaire embarqué dans les ressources, jamais celui de l'archive asar", () => {
    const resources = "/opt/os/resources";
    const embedded = packagedClaudeBinaryPath(resources, "linux");
    expect(
      resolveClaudeBinary({
        isPackaged: true,
        resourcesPath: resources,
        platform: "linux",
        arch: "x64",
        resolve: sdk,
        exists: (file) => file === embedded,
      }),
    ).toBe(embedded);
  });

  it("empaqueté sans binaire embarqué : null (le SDK ne sait pas lancer un binaire de l'asar)", () => {
    expect(
      resolveClaudeBinary({
        isPackaged: true,
        resourcesPath: "/opt/os/resources",
        platform: "linux",
        arch: "x64",
        resolve: sdk,
        exists: () => false,
      }),
    ).toBeNull();
  });

  it("en développement : le binaire du paquet de plateforme du SDK", () => {
    expect(
      resolveClaudeBinary({
        isPackaged: false,
        resourcesPath: "/electron/resources",
        platform: "darwin",
        arch: "arm64",
        resolve: sdk,
        exists: () => true,
      }),
    ).toBe("/repo/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude");
  });
});

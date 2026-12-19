import { describe, expect, it } from "vitest";
import { claudeBinaryCandidates, resolveLoginBinary } from "./claude-binary-locator";

describe("claudeBinaryCandidates (#216)", () => {
  it("Windows : claude.exe du paquet de la plateforme", () => {
    expect(claudeBinaryCandidates("win32", "x64")).toEqual([
      "@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe",
    ]);
  });

  it("macOS : claude du paquet de la plateforme", () => {
    expect(claudeBinaryCandidates("darwin", "arm64")).toEqual([
      "@anthropic-ai/claude-agent-sdk-darwin-arm64/claude",
    ]);
  });

  it("Linux : glibc puis musl", () => {
    expect(claudeBinaryCandidates("linux", "x64")).toEqual([
      "@anthropic-ai/claude-agent-sdk-linux-x64/claude",
      "@anthropic-ai/claude-agent-sdk-linux-x64-musl/claude",
    ]);
  });
});

describe("resolveLoginBinary (#216)", () => {
  const throwing = () => {
    throw new Error("introuvable");
  };

  it("le binaire configuré l'emporte, sans rien résoudre", () => {
    expect(
      resolveLoginBinary({
        configured: "C:\\app\\claude.exe",
        platform: "win32",
        arch: "x64",
        resolve: throwing,
      }),
    ).toBe("C:\\app\\claude.exe");
  });

  it("sinon, le binaire du paquet SDK de la plateforme", () => {
    expect(
      resolveLoginBinary({
        platform: "darwin",
        arch: "arm64",
        resolve: (id) => `/sdk/node_modules/${id}`,
      }),
    ).toBe("/sdk/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude");
  });

  it("Linux : essaie musl quand glibc est absent", () => {
    expect(
      resolveLoginBinary({
        platform: "linux",
        arch: "x64",
        resolve: (id) => {
          if (!id.includes("musl")) throw new Error("absent");
          return `/m/${id}`;
        },
      }),
    ).toBe("/m/@anthropic-ai/claude-agent-sdk-linux-x64-musl/claude");
  });

  it("sinon null", () => {
    expect(resolveLoginBinary({ platform: "win32", arch: "x64", resolve: throwing })).toBeNull();
  });
});

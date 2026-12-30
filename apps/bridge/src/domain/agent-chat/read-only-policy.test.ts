import { describe, expect, it } from "vitest";
import { isForbiddenChatSegment } from "./read-only-policy";

describe("isForbiddenChatSegment", () => {
  it.each([
    ".env",
    "prod.env",
    "docker.env",
    "PROD.ENV",
    "prod.env.local",
    "credentials.json",
    ".credentials.json",
    "aws-credentials.yml",
    "secrets.json",
    "secrets.yaml",
    "secrets.prod.yml",
    "client_secret.json",
    "settings.local.json",
    "ENV~1",
    "NPMRC~1",
    "CREDEN~1.JSO",
    "SSH~1",
  ])("refuse %s", (segment) => {
    expect(isForbiddenChatSegment(segment)).toBe(true);
  });

  it.each([
    "a.ts",
    "env.ts",
    "environment.md",
    "secrets.ts",
    "credentials-form.tsx",
    "settings.json",
    "package.json",
    "brouillon~.txt",
    ".",
    "..",
  ])("laisse lire %s", (segment) => {
    expect(isForbiddenChatSegment(segment)).toBe(false);
  });
});

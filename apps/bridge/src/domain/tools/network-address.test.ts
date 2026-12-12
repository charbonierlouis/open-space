import { describe, expect, it } from "vitest";
import { isInternalHost, isLocalHost } from "./network-address";

describe("isLocalHost", () => {
  it.each(["127.0.0.1", "localhost", "[::1]"])("%s : cet ordinateur", (host) => {
    expect(isLocalHost(host)).toBe(true);
  });
  it("une adresse privée n'est pas locale au sens des connecteurs", () => {
    expect(isLocalHost("192.168.1.2")).toBe(false);
    expect(isLocalHost("mcp.example")).toBe(false);
  });
});

describe("isInternalHost", () => {
  it.each([
    "localhost",
    "app.localhost",
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.0.9",
    "169.254.169.254",
    "0.0.0.0",
    "[::1]",
    "[fc00::1]",
    "[fe80::1]",
    "[::ffff:10.0.0.1]",
  ])("%s est interne", (host) => {
    expect(isInternalHost(host)).toBe(true);
  });
  it.each(["mcp.example", "8.8.8.8", "172.32.0.1", "[2001:db8::1]"])("%s est public", (host) => {
    expect(isInternalHost(host)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { isLocalNetworkHost } from "./local-network";

describe("isLocalNetworkHost", () => {
  it.each([
    "localhost",
    "LOCALHOST.",
    "app.localhost",
    "imprimante.local",
    "127.0.0.1",
    "127.8.9.10",
    "0.0.0.0",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.20",
    "169.254.169.254",
    "100.64.0.1",
    "::1",
    "[::1]",
    "::",
    "fe80::1",
    "febf::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "[::ffff:a00:1]",
  ])("%s est du réseau local", (host) => {
    expect(isLocalNetworkHost(host)).toBe(true);
  });

  it.each([
    "example.com",
    "localhost.example.com",
    "notlocal",
    "8.8.8.8",
    "172.15.0.1",
    "172.32.0.1",
    "192.169.0.1",
    "169.253.0.1",
    "100.63.0.1",
    "2606:4700::1111",
    "fec0::1",
    "::ffff:8.8.8.8",
    "",
  ])("%s n'en est pas", (host) => {
    expect(isLocalNetworkHost(host)).toBe(false);
  });
});

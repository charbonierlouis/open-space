import { describe, expect, it } from "vitest";
import { checkProbeAddress } from "./probe-address";

describe("checkProbeAddress", () => {
  it.each([
    "https://mcp.example/mcp",
    "http://127.0.0.1:8080/mcp",
    "http://localhost:3000/sse",
    "http://[::1]:9000/mcp",
    "https://127.0.0.1:8443/mcp",
  ])("%s : acceptée", (url) => {
    expect(checkProbeAddress(url)).toEqual({ ok: true, url: new URL(url).href });
  });

  it.each([
    "",
    "pas une url",
    "ftp://mcp.example/x",
    "http://mcp.example/mcp",
    "http://192.168.1.5/mcp",
    "https://user:pass@mcp.example/mcp",
    "https://mcp.example/mcp#frag",
    "https://mcp.example/mcp?api_key=abc",
    "https://mcp.example/\u0007",
  ])("%j : invalide (règles partagées)", (url) => {
    expect(checkProbeAddress(url)).toEqual({ ok: false, outcome: "invalid" });
  });

  it.each([
    "https://10.0.0.5/mcp",
    "https://192.168.1.10/mcp",
    "https://172.16.0.1/mcp",
    "https://169.254.169.254/latest",
    "https://0.0.0.0/mcp",
    "https://[fd12::1]/mcp",
    "https://[::ffff:10.0.0.1]/mcp",
    "https://app.localhost/mcp",
  ])("%s : hôte non local mais interne, refusé", (url) => {
    expect(checkProbeAddress(url)).toEqual({ ok: false, outcome: "forbidden_address" });
  });

  it("une adresse publique en IP littérale reste permise", () => {
    expect(checkProbeAddress("https://8.8.8.8/mcp").ok).toBe(true);
  });
});

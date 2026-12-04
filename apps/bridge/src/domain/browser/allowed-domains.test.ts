import { describe, expect, it } from "vitest";
import { isDomainAllowed } from "./allowed-domains";

describe("isDomainAllowed", () => {
  it("n'impose aucune restriction sans liste", () => {
    expect(isDomainAllowed({}, "n-importe-quoi.example")).toBe(true);
  });

  it("demande pour tout domaine quand la liste est vide", () => {
    expect(isDomainAllowed({ allowedDomains: [] }, "example.com")).toBe(false);
  });

  it("autorise le domaine de la liste et ses sous-domaines", () => {
    const policy = { allowedDomains: ["example.com"] };
    expect(isDomainAllowed(policy, "example.com")).toBe(true);
    expect(isDomainAllowed(policy, "shop.example.com")).toBe(true);
    expect(isDomainAllowed(policy, "a.b.example.com")).toBe(true);
  });

  it("n'autorise pas un domaine qui ne fait que finir pareil", () => {
    const policy = { allowedDomains: ["example.com"] };
    expect(isDomainAllowed(policy, "badexample.com")).toBe(false);
    expect(isDomainAllowed(policy, "example.com.evil.test")).toBe(false);
    expect(isDomainAllowed(policy, "com")).toBe(false);
  });

  it("ne remonte pas du sous-domaine au parent", () => {
    expect(isDomainAllowed({ allowedDomains: ["shop.example.com"] }, "example.com")).toBe(false);
  });

  it("compare sans tenir compte de la casse ni du point final", () => {
    const policy = { allowedDomains: ["example.com"] };
    expect(isDomainAllowed(policy, "SHOP.Example.COM")).toBe(true);
    expect(isDomainAllowed(policy, "example.com.")).toBe(true);
  });

  it("admet une adresse IPv4 littérale, sans sous-domaine par préfixe", () => {
    const policy = { allowedDomains: ["127.0.0.1"] };
    expect(isDomainAllowed(policy, "127.0.0.1")).toBe(true);
    expect(isDomainAllowed(policy, "10.127.0.0.1")).toBe(true);
    expect(isDomainAllowed(policy, "128.0.0.1")).toBe(false);
  });

  it("refuse un nom d'hôte vide", () => {
    expect(isDomainAllowed({ allowedDomains: ["example.com"] }, "")).toBe(false);
  });
});

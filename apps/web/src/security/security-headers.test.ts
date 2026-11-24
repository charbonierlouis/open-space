import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, buildSecurityHeaders } from "./security-headers";

const directives = (csp: string) =>
  new Map(
    csp.split(";").map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values] as const;
    }),
  );

describe("buildContentSecurityPolicy", () => {
  const prod = directives(buildContentSecurityPolicy({ isDev: false }));

  it("limite tout à l'origine par défaut", () => {
    expect(prod.get("default-src")).toEqual(["'self'"]);
    expect(prod.get("img-src")).toEqual(["'self'", "data:"]);
  });

  it("n'autorise les scripts que depuis l'origine, jamais eval en production", () => {
    const script = prod.get("script-src")!;
    expect(script).toContain("'self'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script.some((v) => /^https?:|\*/.test(v))).toBe(false);
  });

  it("n'autorise unsafe-eval qu'en développement", () => {
    const dev = directives(buildContentSecurityPolicy({ isDev: true }));
    expect(dev.get("script-src")).toContain("'unsafe-eval'");
  });

  it("limite connect-src à l'origine et au bridge local", () => {
    expect(prod.get("connect-src")).toEqual(["'self'", "ws://127.0.0.1:*", "ws://localhost:*"]);
  });

  it("interdit cadres, objets, base et formulaires externes", () => {
    expect(prod.get("frame-ancestors")).toEqual(["'none'"]);
    expect(prod.get("object-src")).toEqual(["'none'"]);
    expect(prod.get("base-uri")).toEqual(["'self'"]);
    expect(prod.get("form-action")).toEqual(["'self'"]);
  });
});

describe("buildSecurityHeaders", () => {
  it("applique CSP, nosniff et no-referrer à toutes les routes", () => {
    const [rule] = buildSecurityHeaders({ isDev: false });
    expect(rule!.source).toBe("/:path*");
    const byKey = Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]));
    expect(byKey["Content-Security-Policy"]).toBe(buildContentSecurityPolicy({ isDev: false }));
    expect(byKey["X-Content-Type-Options"]).toBe("nosniff");
    expect(byKey["Referrer-Policy"]).toBe("no-referrer");
  });
});

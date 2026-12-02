import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  clerkFrontendApiHost,
} from "./security-headers";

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

describe("Referrer-Policy avec Clerk", () => {
  // Le contrôle anti-robot de Clerk (Cloudflare Turnstile) vérifie le domaine d'origine : avec
  // « no-referrer », l'inscription échoue (« For your security, this request could not be completed »).
  it("envoie l'origine aux services tiers quand Clerk est configuré", () => {
    const key = `pk_test_${Buffer.from("exemple.clerk.accounts.dev$").toString("base64")}`;
    const [rule] = buildSecurityHeaders({ isDev: false, clerkPublishableKey: key });
    const byKey = Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]));
    expect(byKey["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  });
});

describe("CSP avec Clerk (clé publique configurée)", () => {
  // Clé publique Clerk : `pk_test_` + base64 du domaine de l'API frontale, terminé par « $ ».
  const key = `pk_test_${Buffer.from("clerk.exemple.accounts.dev$").toString("base64")}`;
  const csp = directives(buildContentSecurityPolicy({ isDev: false, clerkPublishableKey: key }));

  it("extrait l'hôte de l'API frontale de la clé publique", () => {
    expect(clerkFrontendApiHost(key)).toBe("clerk.exemple.accounts.dev");
    const live = `pk_live_${Buffer.from("clerk.open-space.fr$").toString("base64")}`;
    expect(clerkFrontendApiHost(live)).toBe("clerk.open-space.fr");
  });

  it("refuse une clé absente ou illisible : aucune ouverture de la CSP", () => {
    expect(clerkFrontendApiHost(undefined)).toBeNull();
    expect(clerkFrontendApiHost("")).toBeNull();
    expect(clerkFrontendApiHost("pk_test_")).toBeNull();
    expect(clerkFrontendApiHost("n'importe quoi")).toBeNull();
    // Un hôte qui n'en est pas un (injection de directive) est refusé.
    const evil = `pk_test_${Buffer.from("x; script-src *$").toString("base64")}`;
    expect(clerkFrontendApiHost(evil)).toBeNull();
  });

  it("autorise seulement les origines de Clerk et du contrôle anti-robot", () => {
    expect(csp.get("script-src")).toContain("https://clerk.exemple.accounts.dev");
    expect(csp.get("script-src")).toContain("https://challenges.cloudflare.com");
    expect(csp.get("connect-src")).toContain("https://clerk.exemple.accounts.dev");
    expect(csp.get("connect-src")).toContain("ws://127.0.0.1:*");
    expect(csp.get("img-src")).toContain("https://img.clerk.com");
    expect(csp.get("frame-src")).toEqual(["https://challenges.cloudflare.com"]);
    expect(csp.get("worker-src")).toEqual(["'self'", "blob:"]);
    const all = [...csp.values()].flat();
    expect(all.some((value) => value === "*" || value === "https:")).toBe(false);
  });

  it("sans clé : la CSP reste celle d'avant (aucune origine externe)", () => {
    expect(buildContentSecurityPolicy({ isDev: false, clerkPublishableKey: "" })).toBe(
      buildContentSecurityPolicy({ isDev: false }),
    );
  });
});

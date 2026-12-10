import { describe, expect, it } from "vitest";
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  clerkFrontendApiHost,
  securityOptionsFromEnv,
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

  it("livrables (#124) : cadre PDF en blob: seulement, polices du cadre isolé en data:", () => {
    // Le document `srcdoc` d'un livrable HTML hérite de cette politique : elle ne doit pas
    // bloquer ses polices `data:`, et le lecteur PDF du navigateur s'ouvre dans un cadre `blob:`.
    expect(prod.get("frame-src")).toEqual(["blob:"]);
    expect(prod.get("font-src")).toEqual(["'self'", "data:"]);
    expect(prod.get("img-src")).not.toContain("blob:");
  });

  it("livrables (#153) : l'audio et la vidéo se lisent depuis l'origine ou une adresse blob:, rien d'autre", () => {
    expect(prod.get("media-src")).toEqual(["'self'", "blob:"]);
  });

  it("interdit cadres, objets, base et formulaires externes", () => {
    expect(prod.get("frame-ancestors")).toEqual(["'none'"]);
    expect(prod.get("object-src")).toEqual(["'none'"]);
    expect(prod.get("base-uri")).toEqual(["'self'"]);
    expect(prod.get("form-action")).toEqual(["'self'"]);
  });
});

describe("buildSecurityHeaders", () => {
  const clerkKey = `pk_test_${Buffer.from("exemple.clerk.accounts.dev$").toString("base64")}`;

  it("pose CSP, nosniff, Referrer-Policy et Permissions-Policy", () => {
    const headers = buildSecurityHeaders({ isDev: false, production: false });
    expect(headers["Content-Security-Policy"]).toBe(buildContentSecurityPolicy({ isDev: false }));
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    const permissions = headers["Permissions-Policy"]!;
    for (const feature of ["camera", "microphone", "geolocation"]) {
      expect(permissions).toContain(`${feature}=()`);
    }
    // `interest-cohort` est obsolète : Chrome répond « Unrecognized feature ».
    expect(permissions).not.toContain("interest-cohort");
  });

  // Le contrôle anti-robot de Clerk (Cloudflare Turnstile) vérifie le domaine d'origine : avec
  // « no-referrer », l'inscription échoue. Une seule valeur, avec ou sans Clerk.
  it("envoie la même Referrer-Policy avec ou sans Clerk", () => {
    const withClerk = buildSecurityHeaders({
      isDev: false,
      production: true,
      clerkPublishableKey: clerkKey,
    });
    expect(withClerk["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  });

  it("n'envoie Strict-Transport-Security qu'en production", () => {
    expect(buildSecurityHeaders({ isDev: true, production: false })).not.toHaveProperty(
      "Strict-Transport-Security",
    );
    expect(
      buildSecurityHeaders({ isDev: false, production: true })["Strict-Transport-Security"],
    ).toBe("max-age=63072000; includeSubDomains");
  });
});

describe("securityOptionsFromEnv : lu à l'exécution, pas au build", () => {
  it("lit la clé publique Clerk et le mode dans l'environnement fourni", () => {
    expect(
      securityOptionsFromEnv({ NODE_ENV: "production", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_x" }),
    ).toEqual({ isDev: false, production: true, clerkPublishableKey: "pk_x" });
    expect(securityOptionsFromEnv({ NODE_ENV: "development" })).toEqual({
      isDev: true,
      production: false,
      clerkPublishableKey: undefined,
    });
  });
});

describe("applySecurityHeaders", () => {
  it("ajoute les en-têtes à une réponse existante, sans toucher au reste", () => {
    const response = new Response("ok", { status: 201, headers: { "x-a": "1" } });
    const result = applySecurityHeaders(response, { isDev: false, production: true });
    expect(result).toBe(response);
    expect(result.status).toBe(201);
    expect(result.headers.get("x-a")).toBe("1");
    expect(result.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("reconstruit la réponse quand ses en-têtes sont immuables (redirection, fetch)", async () => {
    const redirect = Response.redirect("https://exemple.test/connexion", 307);
    expect(() => redirect.headers.set("x", "1")).toThrow();
    const result = applySecurityHeaders(redirect, { isDev: false, production: true });
    expect(result.status).toBe(307);
    expect(result.headers.get("location")).toBe("https://exemple.test/connexion");
    expect(result.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(result.headers.get("Content-Security-Policy")).toContain("default-src 'self'");

    const immutable = new Response("corps", { status: 202, statusText: "Accepted" });
    Object.defineProperty(immutable, "headers", { value: new Headers() });
    Object.defineProperty(immutable.headers, "set", {
      value: () => {
        throw new TypeError("immutable");
      },
    });
    const copy = applySecurityHeaders(immutable, { isDev: false });
    expect(copy.status).toBe(202);
    expect(await copy.text()).toBe("corps");
    expect(copy.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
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
    expect(csp.get("frame-src")).toEqual(["blob:", "https://challenges.cloudflare.com"]);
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

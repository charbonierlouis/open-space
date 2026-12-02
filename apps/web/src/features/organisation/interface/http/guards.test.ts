import { describe, expect, it } from "vitest";
import { guardRequest } from "./guards";

const local = { vercel: false };

function request(
  method: string,
  headers: Record<string, string> = {},
  url = "http://localhost:3000/api/offices",
): Request {
  return new Request(url, { method, headers });
}

async function codeOf(response: Response | null): Promise<string | null> {
  if (!response) return null;
  return ((await response.json()) as { error: { code: string } }).error.code;
}

describe("guardRequest : déploiement Vercel", () => {
  it("répond 503 api_disabled sur un déploiement Vercel, même pour une requête locale", async () => {
    const response = guardRequest(request("GET", { host: "localhost:3000" }), { vercel: true });
    expect(response?.status).toBe(503);
    expect(await codeOf(response)).toBe("api_disabled");
  });
});

describe("guardRequest : en-tête Host (DNS rebinding)", () => {
  it.each(["localhost", "localhost:3000", "127.0.0.1:3000", "[::1]:3000", "LOCALHOST:3000"])(
    "accepte %s",
    (host) => {
      expect(guardRequest(request("GET", { host }), local)).toBeNull();
    },
  );

  it.each([
    "evil.example",
    "evil.example:3000",
    "localhost.evil.example",
    "127.0.0.1.evil.example",
    "192.168.1.20:3000",
    "0.0.0.0:3000",
    "localhost:abc",
    "",
  ])("refuse %j avec 403 forbidden_host", async (host) => {
    const response = guardRequest(request("GET", { host }), local);
    expect(response?.status).toBe(403);
    expect(await codeOf(response)).toBe("forbidden_host");
  });

  it("refuse une requête sans en-tête Host (fail-closed)", async () => {
    const response = guardRequest(request("GET"), local);
    expect(response?.status).toBe(403);
    expect(await codeOf(response)).toBe("forbidden_host");
  });

  it("vérifie l'hôte avant l'origine", async () => {
    const response = guardRequest(
      request("POST", { host: "evil.example", origin: "http://evil.example" }),
      local,
    );
    expect(await codeOf(response)).toBe("forbidden_host");
  });
});

describe("guardRequest : origine des écritures", () => {
  const write = (extra: Record<string, string>) =>
    request("POST", { host: "localhost:3000", "content-type": "application/json", ...extra });

  it("accepte une écriture sans Origin (client non navigateur) ou avec la même origine", () => {
    expect(guardRequest(write({}), local)).toBeNull();
    expect(guardRequest(write({ origin: "http://localhost:3000" }), local)).toBeNull();
    expect(guardRequest(write({ "sec-fetch-site": "same-origin" }), local)).toBeNull();
  });

  it.each(["http://evil.example", "http://localhost:4000", "http://127.0.0.1:3000", "null"])(
    "refuse l'Origin %s avec 403 forbidden_origin",
    async (origin) => {
      const response = guardRequest(write({ origin }), local);
      expect(response?.status).toBe(403);
      expect(await codeOf(response)).toBe("forbidden_origin");
    },
  );

  it.each(["cross-site", "same-site", "none"])(
    "refuse Sec-Fetch-Site: %s sur une écriture",
    async (site) => {
      const response = guardRequest(write({ "sec-fetch-site": site }), local);
      expect(await codeOf(response)).toBe("forbidden_origin");
    },
  );

  it.each(["POST", "PATCH", "DELETE"])("contrôle aussi %s", async (method) => {
    const response = guardRequest(
      request(method, { host: "localhost:3000", origin: "http://evil.example" }),
      local,
    );
    expect(await codeOf(response)).toBe("forbidden_origin");
  });

  it("ne contrôle pas l'origine des lectures", () => {
    const response = guardRequest(
      request("GET", { host: "localhost:3000", origin: "http://evil.example" }),
      local,
    );
    expect(response).toBeNull();
  });
});

describe("guardRequest : type de contenu", () => {
  const base = { host: "localhost:3000" };

  it.each(["POST", "PATCH"])("exige application/json sur %s (415)", async (method) => {
    for (const headers of [base, { ...base, "content-type": "text/plain" }]) {
      const response = guardRequest(request(method, headers), local);
      expect(response?.status).toBe(415);
      expect(await codeOf(response)).toBe("unsupported_media_type");
    }
  });

  it("accepte application/json avec paramètres et casse variable", () => {
    for (const type of ["application/json", "Application/JSON; charset=utf-8"]) {
      expect(guardRequest(request("POST", { ...base, "content-type": type }), local)).toBeNull();
    }
  });

  it("n'exige pas de corps JSON pour DELETE ni pour les lectures", () => {
    expect(guardRequest(request("DELETE", base), local)).toBeNull();
    expect(guardRequest(request("GET", base), local)).toBeNull();
  });

  it("répond sans mise en cache", () => {
    const response = guardRequest(request("GET"), local);
    expect(response?.headers.get("cache-control")).toBe("no-store");
  });
});

describe("guardRequest : authentification en place (Clerk configuré)", () => {
  const authenticated = { vercel: false, authenticated: true };

  it("laisse passer un hôte non local : l'authentification protège l'API", () => {
    const response = guardRequest(
      request("GET", { host: "open-space.example.com" }, "https://open-space.example.com/api/x"),
      authenticated,
    );
    expect(response).toBeNull();
  });

  it("laisse passer un déploiement Vercel : l'API n'y est plus désactivée", () => {
    const response = guardRequest(request("GET", { host: "app.vercel.app" }), {
      vercel: true,
      authenticated: true,
    });
    expect(response).toBeNull();
  });

  it("sans Clerk, hôte non local et Vercel restent refusés (mode développement local)", () => {
    expect(
      guardRequest(request("GET", { host: "open-space.example.com" }), {
        vercel: false,
        authenticated: false,
      })?.status,
    ).toBe(403);
    expect(
      guardRequest(request("GET", { host: "localhost:3000" }), {
        vercel: true,
        authenticated: false,
      })?.status,
    ).toBe(503);
  });

  it("garde la protection des écritures : origine étrangère et type de contenu", async () => {
    const host = "open-space.example.com";
    const crossSite = guardRequest(
      request("POST", { host, origin: "https://evil.example", "content-type": "application/json" }),
      authenticated,
    );
    expect(await codeOf(crossSite)).toBe("forbidden_origin");
    const notJson = guardRequest(
      request("POST", { host, origin: `https://${host}`, "content-type": "text/plain" }),
      authenticated,
    );
    expect(await codeOf(notJson)).toBe("unsupported_media_type");
    const fine = guardRequest(
      request("POST", { host, origin: `https://${host}`, "content-type": "application/json" }),
      authenticated,
    );
    expect(fine).toBeNull();
  });
});

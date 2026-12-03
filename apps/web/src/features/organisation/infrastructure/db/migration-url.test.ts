import { describe, expect, it } from "vitest";
import { migrationUrl } from "./migration-url";

describe("adresse de migration (drizzle-kit, #141)", () => {
  it("préfère la connexion directe", () => {
    expect(migrationUrl({ DATABASE_URL_UNPOOLED: "direct", DATABASE_URL: "pool" })).toBe("direct");
  });

  it("se rabat sur DATABASE_URL quand la connexion directe est absente ou vide", () => {
    expect(migrationUrl({ DATABASE_URL: "pool" })).toBe("pool");
    expect(migrationUrl({ DATABASE_URL_UNPOOLED: "  ", DATABASE_URL: "pool" })).toBe("pool");
  });

  it("renvoie une chaîne vide sans aucune adresse", () => {
    expect(migrationUrl({})).toBe("");
  });
});

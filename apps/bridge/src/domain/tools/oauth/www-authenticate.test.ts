import { describe, expect, it } from "vitest";
import { resourceMetadataUrlOf } from "./www-authenticate";

describe("resourceMetadataUrlOf (en-tête WWW-Authenticate)", () => {
  it("lit resource_metadata d'un défi Bearer", () => {
    expect(
      resourceMetadataUrlOf(
        'Bearer realm="mcp", resource_metadata="https://mcp.example/.well-known/oauth-protected-resource"',
      ),
    ).toBe("https://mcp.example/.well-known/oauth-protected-resource");
  });

  it("insensible à la casse du schéma et du paramètre, valeur sans guillemets acceptée", () => {
    expect(resourceMetadataUrlOf("bearer Resource_Metadata=https://a.example/m")).toBe(
      "https://a.example/m",
    );
  });

  it("garde la bonne valeur parmi d'autres paramètres, virgules comprises dans les guillemets", () => {
    expect(
      resourceMetadataUrlOf(
        'Bearer error="invalid_token", error_description="a, b", resource_metadata="https://a.example/m?x=1,2"',
      ),
    ).toBe("https://a.example/m?x=1,2");
  });

  it("ignore le paramètre d'un défi d'un autre schéma", () => {
    expect(
      resourceMetadataUrlOf('Basic realm="x", resource_metadata="https://a.example/m"'),
    ).toBeUndefined();
  });

  it("paramètre dont le nom n'est que le suffixe d'un autre : ignoré", () => {
    expect(
      resourceMetadataUrlOf('Bearer my_resource_metadata="https://a.example/m"'),
    ).toBeUndefined();
  });

  it.each(["", "Bearer", 'Bearer realm="x"', 'Bearer resource_metadata=""'])(
    "aucune adresse dans %j",
    (header) => {
      expect(resourceMetadataUrlOf(header)).toBeUndefined();
    },
  );

  it("refuse une valeur démesurée", () => {
    expect(
      resourceMetadataUrlOf(`Bearer resource_metadata="https://a.example/${"a".repeat(5000)}"`),
    ).toBeUndefined();
  });
});

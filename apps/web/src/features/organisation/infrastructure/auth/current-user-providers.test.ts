import { describe, expect, it } from "vitest";
import {
  ClerkCurrentUserProvider,
  NoSessionCurrentUserProvider,
  StaticCurrentUserProvider,
} from "./current-user-providers";

describe("ClerkCurrentUserProvider", () => {
  it("renvoie l'identifiant de la session Clerk", async () => {
    const provider = new ClerkCurrentUserProvider(async () => ({ userId: "user_123" }));
    expect(await provider.current()).toEqual({ userId: "user_123" });
  });

  it("renvoie null sans session (userId nul ou vide)", async () => {
    expect(await new ClerkCurrentUserProvider(async () => ({ userId: null })).current()).toBeNull();
    expect(await new ClerkCurrentUserProvider(async () => ({ userId: "" })).current()).toBeNull();
  });

  it("ne rattrape pas une panne de Clerk : l'erreur remonte (500, jamais une session présumée)", async () => {
    const provider = new ClerkCurrentUserProvider(async () => {
      throw new Error("Clerk indisponible");
    });
    await expect(provider.current()).rejects.toThrow("Clerk indisponible");
  });
});

describe("NoSessionCurrentUserProvider", () => {
  it("ne connaît personne (fail-closed : l'API répond 401)", async () => {
    expect(await new NoSessionCurrentUserProvider().current()).toBeNull();
  });
});

describe("StaticCurrentUserProvider", () => {
  it("renvoie toujours le même utilisateur (développement local sans Clerk)", async () => {
    expect(await new StaticCurrentUserProvider("dev-user").current()).toEqual({
      userId: "dev-user",
    });
  });
});

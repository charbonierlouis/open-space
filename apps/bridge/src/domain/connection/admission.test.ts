import { describe, expect, it } from "vitest";
import {
  admitConnection,
  isMessageTooLarge,
  MAX_MESSAGE_BYTES,
  MAX_PENDING_CONNECTIONS,
  MAX_PREAUTH_MESSAGE_BYTES,
} from "./admission";

describe("admitConnection : limite des connexions en attente d'appairage", () => {
  it("admet tant que la limite n'est pas atteinte", () => {
    expect(MAX_PENDING_CONNECTIONS).toBe(8);
    expect(admitConnection(0)).toBe("admit");
    expect(admitConnection(MAX_PENDING_CONNECTIONS - 1)).toBe("admit");
  });

  it("refuse (réessayer plus tard) dès que la limite est atteinte", () => {
    expect(admitConnection(MAX_PENDING_CONNECTIONS)).toBe("try_again_later");
    expect(admitConnection(MAX_PENDING_CONNECTIONS + 5)).toBe("try_again_later");
  });
});

describe("isMessageTooLarge : taille maximale selon l'état d'authentification", () => {
  it("avant appairage : 4 Ko maximum", () => {
    expect(MAX_PREAUTH_MESSAGE_BYTES).toBe(4 * 1024);
    expect(isMessageTooLarge(MAX_PREAUTH_MESSAGE_BYTES, false)).toBe(false);
    expect(isMessageTooLarge(MAX_PREAUTH_MESSAGE_BYTES + 1, false)).toBe(true);
  });

  it("après appairage : 1 Mo maximum", () => {
    expect(MAX_MESSAGE_BYTES).toBe(1024 * 1024);
    expect(isMessageTooLarge(MAX_PREAUTH_MESSAGE_BYTES + 1, true)).toBe(false);
    expect(isMessageTooLarge(MAX_MESSAGE_BYTES, true)).toBe(false);
    expect(isMessageTooLarge(MAX_MESSAGE_BYTES + 1, true)).toBe(true);
  });
});

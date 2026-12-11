import { describe, expect, it } from "vitest";
import { isSafeSessionId } from "./session-id";

describe("isSafeSessionId (Mcp-Session-Id à rendre au serveur)", () => {
  it.each(["abc123", "1868a90c-aaaa-bbbb-cccc-0123456789ab", "a".repeat(256), "~!"])(
    "%s : accepté",
    (id) => {
      expect(isSafeSessionId(id)).toBe(true);
    },
  );
  it.each([undefined, "", "a".repeat(257), "a b", "a\tb", "a\r\nX: y", "é", "a\u007f"])(
    "%j : refusé",
    (id) => {
      expect(isSafeSessionId(id)).toBe(false);
    },
  );
});

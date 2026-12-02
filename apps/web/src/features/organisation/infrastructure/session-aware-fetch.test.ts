import { describe, expect, it, vi } from "vitest";
import { createSessionAwareFetch } from "./session-aware-fetch";

const respond = (status: number) => async () => new Response("{}", { status });

describe("createSessionAwareFetch", () => {
  it("signale un 401 et renvoie la réponse intacte", async () => {
    const onUnauthenticated = vi.fn();
    const f = createSessionAwareFetch(respond(401), onUnauthenticated);
    const response = await f("/api/offices");
    expect(response.status).toBe(401);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it.each([200, 400, 403, 404, 429, 500])("ne signale rien pour un %i", async (status) => {
    const onUnauthenticated = vi.fn();
    await createSessionAwareFetch(respond(status), onUnauthenticated)("/api/offices");
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it("transmet l'URL et les options, et laisse passer les erreurs réseau", async () => {
    const inner = vi.fn(async () => new Response("{}"));
    await createSessionAwareFetch(inner, vi.fn())("/api/x", { method: "POST" });
    expect(inner).toHaveBeenCalledWith("/api/x", { method: "POST" });
    const failing = createSessionAwareFetch(
      async () => Promise.reject(new Error("réseau")),
      vi.fn(),
    );
    await expect(failing("/api/x")).rejects.toThrow("réseau");
  });
});

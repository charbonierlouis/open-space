import { describe, expect, it } from "vitest";
import { FakeLinkCodes, FakeLogger, FakeOpener } from "../testing/fakes";
import { OpenOpenSpace } from "./open-open-space";

const issued = { kind: "issued", code: "K7M4QX", expiresAt: 9, port: 4317 } as const;

function setup(webUrl = "https://app.example.com/office?x=1", outcome: object = issued) {
  const opener = new FakeOpener();
  const logger = new FakeLogger();
  const linkCodes = new FakeLinkCodes(outcome as never);
  return { opener, logger, linkCodes, open: new OpenOpenSpace(opener, webUrl, logger, linkCodes) };
}

describe("OpenOpenSpace", () => {
  it("ouvre l'URL de lien (origine seule, code et port dans le fragment) quand un code est émis", async () => {
    const { open, opener } = setup();
    await open.execute();
    expect(opener.opened).toEqual(["https://app.example.com/relier#code=K7M4QX&port=4317"]);
  });

  it.each([["indisponible (verrouillage, bridge pas prêt, délai)", { kind: "unavailable" }]])(
    "repli : ouvre le site sans code quand le code est %s",
    async (_name, outcome) => {
      const { open, opener } = setup("https://app.example.com/office?x=1", outcome);
      await open.execute();
      expect(opener.opened).toEqual(["https://app.example.com/office?x=1"]);
      expect(opener.opened[0]).not.toContain("code=");
    },
  );

  it("refuse une URL qui n'est pas http(s), sans demander de code", async () => {
    const { open, opener, logger, linkCodes } = setup("file:///etc/passwd");
    await open.execute();
    expect(opener.opened).toEqual([]);
    expect(linkCodes.requests).toBe(0);
    expect(logger.errors.join()).toContain("file:///etc/passwd");
  });

  it("n'écrit jamais l'URL de lien dans le journal, même en cas d'échec de l'ouverture", async () => {
    const { open, opener, logger } = setup();
    opener.openExternal = async (url) => {
      throw new Error(`échec sur ${url} (code=K7M4QX)`);
    };
    await open.execute();
    expect(logger.errors).toHaveLength(1);
    const logged = JSON.stringify([logger.infos, logger.errors]);
    expect(logged).not.toContain("K7M4QX");
    expect(logged).not.toContain("/relier");
  });

  it("une demande de code qui échoue (exception) se replie sur le site sans code", async () => {
    const { open, opener, linkCodes } = setup();
    linkCodes.issueLinkCode = async () => {
      throw new Error("boum");
    };
    await open.execute();
    expect(opener.opened).toEqual(["https://app.example.com/office?x=1"]);
  });
});

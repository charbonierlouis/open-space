import { describe, expect, it } from "vitest";
import { FakeLinkCodes, FakeLogger, FakeOpener, ManualScheduler } from "../testing/fakes";
import { OpenOpenSpace } from "./open-open-space";

const issued = { kind: "issued", code: "K7M4QX", expiresAt: 9, port: 4317 } as const;

function setup(webUrl = "https://app.example.com/office?x=1", outcome: object = issued) {
  const opener = new FakeOpener();
  const logger = new FakeLogger();
  const linkCodes = new FakeLinkCodes(outcome as never);
  const scheduler = new ManualScheduler();
  return {
    opener,
    logger,
    linkCodes,
    scheduler,
    open: new OpenOpenSpace(opener, webUrl, logger, linkCodes, scheduler),
  };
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

  it("deux execute() simultanés partagent une seule demande de code et une seule ouverture", async () => {
    const { open, opener, linkCodes } = setup();
    await Promise.all([open.execute(), open.execute(), open.execute()]);
    expect(linkCodes.requests).toBe(1);
    expect(opener.opened).toHaveLength(1);
  });

  it("anti-rebond : après une ouverture réussie, un nouveau clic dans les 3 s ne fait rien", async () => {
    const { open, opener, linkCodes, scheduler } = setup();
    await open.execute();
    expect(scheduler.pendingDelays).toEqual([3_000]);
    await open.execute();
    expect(linkCodes.requests).toBe(1);
    expect(opener.opened).toHaveLength(1);
    scheduler.fireAll();
    await open.execute();
    expect(opener.opened).toHaveLength(2);
  });

  it("une ouverture en échec ne déclenche pas l'anti-rebond (on peut réessayer)", async () => {
    const { open, opener, scheduler } = setup();
    const openOnce = opener.openExternal.bind(opener);
    opener.openExternal = async () => {
      throw new Error("pas de navigateur");
    };
    await open.execute();
    expect(scheduler.pendingDelays).toEqual([]);
    opener.openExternal = openOnce;
    await open.execute();
    expect(opener.opened).toHaveLength(1);
  });

  it("indique si Open Space a été ouvert depuis le démarrage", async () => {
    const { open } = setup();
    expect(open.hasOpened()).toBe(false);
    await open.execute();
    expect(open.hasOpened()).toBe(true);
  });
});

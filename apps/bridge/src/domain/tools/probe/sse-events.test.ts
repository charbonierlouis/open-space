import { describe, expect, it } from "vitest";
import { firstSseEvents, hasFirstSseEvent } from "./sse-events";

describe("firstSseEvents", () => {
  it("lit un événement nommé et sa donnée", () => {
    expect(firstSseEvents("event: endpoint\ndata: /messages?session=1\n\n")).toEqual([
      { event: "endpoint", data: "/messages?session=1" },
    ]);
  });

  it("événement sans nom : `message`", () => {
    expect(firstSseEvents("data: {}\n\n")).toEqual([{ event: "message", data: "{}" }]);
  });

  it("joint les lignes de données par un saut de ligne", () => {
    expect(firstSseEvents("data: a\ndata: b\n\n")).toEqual([{ event: "message", data: "a\nb" }]);
  });

  it("ignore les commentaires et les blocs vides", () => {
    expect(firstSseEvents(": ping\n\n\n\nevent: x\ndata: y\n\n")).toEqual([
      { event: "x", data: "y" },
    ]);
  });

  it("accepte les fins de ligne CRLF et CR", () => {
    expect(firstSseEvents("event: a\r\ndata: b\r\n\r\n")).toEqual([{ event: "a", data: "b" }]);
    expect(firstSseEvents("event: a\rdata: b\r\r")).toEqual([{ event: "a", data: "b" }]);
  });

  it("retire une seule espace après les deux-points", () => {
    expect(firstSseEvents("data:  x\n\n")).toEqual([{ event: "message", data: " x" }]);
    expect(firstSseEvents("data:x\n\n")).toEqual([{ event: "message", data: "x" }]);
  });

  it("un événement non terminé n'est pas rendu, sauf une fois le flux fini", () => {
    expect(firstSseEvents("event: endpoint\ndata: /m")).toEqual([]);
    expect(firstSseEvents("event: endpoint\ndata: /m", true)).toEqual([
      { event: "endpoint", data: "/m" },
    ]);
  });

  it("texte qui n'est pas du SSE : aucun événement", () => {
    expect(firstSseEvents("<html><body>Bonjour</body></html>")).toEqual([]);
    expect(firstSseEvents("")).toEqual([]);
  });
});

describe("hasFirstSseEvent", () => {
  it("vrai dès le premier événement complet", () => {
    expect(hasFirstSseEvent("event: endpoint\ndata: /m\n\n")).toBe(true);
  });
  it("faux avant", () => {
    expect(hasFirstSseEvent("event: endpoint\ndata: /m\n")).toBe(false);
    expect(hasFirstSseEvent(": ping\n\n")).toBe(false);
  });
});

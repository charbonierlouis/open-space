import { describe, expect, it } from "vitest";
import { toBridgeEvent } from "./event-mapper";

describe("toBridgeEvent — connecteurs Claude Code (#290)", () => {
  it("ConnectorsListed ok → connectors.listed", () => {
    expect(
      toBridgeEvent({
        kind: "ConnectorsListed",
        listing: {
          state: "ok",
          truncated: false,
          connectors: [
            {
              name: "github",
              status: "connected",
              scope: "user",
              removable: true,
              transport: "stdio",
              program: "npx",
            },
          ],
        },
      }),
    ).toEqual({
      type: "connectors.listed",
      state: "ok",
      truncated: false,
      connectors: [
        {
          name: "github",
          status: "connected",
          scope: "user",
          removable: true,
          transport: "stdio",
          program: "npx",
        },
      ],
    });
  });

  it("ConnectorsListed unavailable → connectors.listed unavailable", () => {
    expect(toBridgeEvent({ kind: "ConnectorsListed", listing: { state: "unavailable" } })).toEqual({
      type: "connectors.listed",
      state: "unavailable",
    });
  });
});

describe("toBridgeEvent — autoAllowed (#297)", () => {
  it("ConnectorsListed : autoAllowed est relayé tel quel", () => {
    const event = toBridgeEvent({
      kind: "ConnectorsListed",
      listing: {
        state: "ok",
        truncated: false,
        connectors: [
          {
            name: "figma",
            status: "connected",
            scope: "user",
            removable: true,
            transport: "stdio",
            autoAllowed: true,
          },
        ],
      },
    });
    expect(event).toMatchObject({ connectors: [{ name: "figma", autoAllowed: true }] });
  });
});

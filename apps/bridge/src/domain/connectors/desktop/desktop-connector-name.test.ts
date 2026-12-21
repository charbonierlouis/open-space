import { describe, expect, it } from "vitest";
import { desktopConnectorNameOf } from "./desktop-connector-name";

describe("desktopConnectorNameOf", () => {
  it.each([
    ["youtube", "youtube"],
    ["you-tube-2", "you-tube-2"],
    ["YouTube Uploader", "youtube-uploader"],
    ["my_server", "my-server"],
    ["Café.Net!", "cafenet"],
    ["Ça va Été", "ca-va-ete"],
    ["--a  b--", "a-b"],
    ["a".repeat(60), "a".repeat(40)],
    ["!!!", ""],
  ])("%j -> %j", (input, expected) => {
    expect(desktopConnectorNameOf(input)).toBe(expected);
  });
});

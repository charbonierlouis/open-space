import { describe, expect, it } from "vitest";
import { currentOrigin, currentProtocol, isSafariUserAgent } from "./browser-environment";

const SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const CHROME =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const IOS_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Mobile Safari/537.36";

describe("isSafariUserAgent", () => {
  it("reconnaît Safari", () => {
    expect(isSafariUserAgent(SAFARI)).toBe(true);
  });

  it.each([
    ["Chrome", CHROME],
    ["Chrome iOS", IOS_CHROME],
    ["navigateur Android", ANDROID],
    ["Firefox", "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0"],
  ])("ne confond pas avec %s", (_name, ua) => {
    expect(isSafariUserAgent(ua)).toBe(false);
  });
});

describe("hors navigateur", () => {
  it("origine et protocole sont vides", () => {
    expect(currentOrigin()).toBeNull();
    expect(currentProtocol()).toBeNull();
  });
});

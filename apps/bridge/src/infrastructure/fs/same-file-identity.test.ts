import { describe, expect, it } from "vitest";
import { sameFileIdentity } from "./same-file-identity.js";

describe("sameFileIdentity", () => {
  it("Linux : même ino et même dev", () => {
    expect(sameFileIdentity({ ino: 5, dev: 2 }, { ino: 5, dev: 2 }, "linux")).toBe(true);
  });

  it("Linux : dev différent => fichier différent", () => {
    expect(sameFileIdentity({ ino: 5, dev: 2 }, { ino: 5, dev: 3 }, "linux")).toBe(false);
  });

  it("Linux : dev 0 contre non nul reste refusé", () => {
    expect(sameFileIdentity({ ino: 5, dev: 0 }, { ino: 5, dev: 2 }, "linux")).toBe(false);
  });

  it("macOS : ino différent => fichier différent", () => {
    expect(sameFileIdentity({ ino: 5, dev: 2 }, { ino: 6, dev: 2 }, "darwin")).toBe(false);
  });

  it("Windows : lstat (dev 0) contre fstat (numéro de volume), même ino => même fichier", () => {
    expect(sameFileIdentity({ ino: 9, dev: 0 }, { ino: 9, dev: 2755691503 }, "win32")).toBe(true);
    expect(sameFileIdentity({ ino: 9, dev: 2755691503 }, { ino: 9, dev: 0 }, "win32")).toBe(true);
  });

  it("Windows : dev 0 contre non nul mais ino différent => fichier remplacé", () => {
    expect(sameFileIdentity({ ino: 9, dev: 0 }, { ino: 10, dev: 2755691503 }, "win32")).toBe(false);
  });

  it("Windows : deux dev non nuls différents => refusé", () => {
    expect(sameFileIdentity({ ino: 9, dev: 1 }, { ino: 9, dev: 2 }, "win32")).toBe(false);
  });
});

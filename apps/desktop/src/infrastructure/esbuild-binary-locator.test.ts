import { describe, expect, it } from "vitest";
import { packagedEsbuildBinaryPath } from "./esbuild-binary-locator";

describe("packagedEsbuildBinaryPath", () => {
  it("macOS et Linux : bin/esbuild du paquet de plateforme, hors de l'archive asar", () => {
    expect(
      packagedEsbuildBinaryPath(
        "/Applications/Open Space.app/Contents/Resources",
        "darwin",
        "arm64",
      ),
    ).toBe(
      "/Applications/Open Space.app/Contents/Resources/app.asar.unpacked/node_modules/@esbuild/darwin-arm64/bin/esbuild",
    );
    expect(packagedEsbuildBinaryPath("/opt/open-space/resources", "linux", "x64")).toBe(
      "/opt/open-space/resources/app.asar.unpacked/node_modules/@esbuild/linux-x64/bin/esbuild",
    );
  });

  it("Windows : esbuild.exe à la racine du paquet", () => {
    expect(packagedEsbuildBinaryPath("C:\\r", "win32", "x64").replaceAll("\\", "/")).toMatch(
      /app\.asar\.unpacked\/node_modules\/@esbuild\/win32-x64\/esbuild\.exe$/,
    );
  });
});

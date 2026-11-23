import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  // Le package partagé n'est pas publié : on l'embarque dans le binaire du bridge.
  noExternal: ["@open-space/shared"],
  banner: { js: "#!/usr/bin/env node" },
});

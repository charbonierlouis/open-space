import { defineConfig } from "vitest/config";

/**
 * Couverture (voir docs/architecture.md, « TDD ») : le seuil ne porte que sur les couches
 * `domain` et `application`, testées sans Electron ni I/O. Les adapters (`infrastructure`,
 * `interface`) ont leurs propres tests d'intégration, sans seuil imposé.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // L'hôte du bridge est lancé dans un vrai processus Node : démarrage de la composition complète.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/domain/**/*.ts", "src/application/**/*.ts"],
      exclude: ["**/*.test.ts", "**/*.d.ts", "src/testing/**"],
      reporter: ["text", "html"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});

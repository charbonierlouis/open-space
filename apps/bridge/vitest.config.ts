import { defineConfig } from "vitest/config";

/**
 * Couverture (voir docs/architecture.md, « TDD ») : le seuil ne porte que sur les couches
 * `domain` et `application`, testées sans I/O. Les adapters (`infrastructure`, `interface`) et la
 * racine de composition sont couverts par leurs propres tests, sans seuil imposé.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Tous les fichiers de ces couches comptent, y compris ceux qu'aucun test n'importe.
      include: ["src/domain/**/*.ts", "src/application/**/*.ts"],
      // Les doubles de ports (src/testing) ne sont pas du code de production.
      exclude: ["**/*.test.ts", "**/*.d.ts", "src/testing/**"],
      reporter: ["text", "html"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});

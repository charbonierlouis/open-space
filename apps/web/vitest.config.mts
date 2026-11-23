import { defineConfig } from "vitest/config";

/**
 * Couverture (voir docs/architecture.md, « TDD ») : le seuil ne porte que sur les couches
 * `domain` et `application` de chaque fonctionnalité (`src/features/<contexte>/…`), testées sans
 * navigateur ni React. L'UI et les adapters sont testés séparément, sans seuil imposé.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Tous les fichiers de ces couches comptent, y compris ceux qu'aucun test n'importe.
      include: ["src/**/domain/**/*.ts", "src/**/application/**/*.ts"],
      exclude: ["**/*.test.ts", "**/*.d.ts"],
      reporter: ["text", "html"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});

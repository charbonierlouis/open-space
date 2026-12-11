import { defineConfig } from "vitest/config";

/**
 * Couverture du shared kernel (voir docs/architecture.md, « TDD ») : depuis que des fonctions pures
 * y sont entrées (règle « outil interdit », #69), `src/domain` a son script `test` et le même seuil
 * que le domaine des apps. Les contrats (`src/contracts`) restent des types, vérifiés par
 * `tsc --noEmit` (`*.typetest.ts`).
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Tous les fichiers du shared kernel comptent, y compris ceux qu'aucun test n'importe.
      include: ["src/domain/**/*.ts"],
      exclude: ["**/*.test.ts"],
      reporter: ["text"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});

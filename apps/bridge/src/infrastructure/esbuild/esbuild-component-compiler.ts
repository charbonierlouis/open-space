import {
  context,
  transform,
  type BuildContext,
  type BuildFailure,
  type Message,
  type Plugin,
} from "esbuild";
import type {
  ComponentCompilation,
  ComponentCompiler,
  ComponentCompileInput,
} from "../../application/ports/component-compiler";
import {
  type ComponentLanguage,
  formatCompileMessage,
  isComponentModule,
} from "../../domain/workspace/component-compilation";
import { librariesResolveDir } from "./embedded-libraries";
import { tailwindCssFor, TailwindOutputTooLarge } from "./tailwind-css";

/** Délai de compilation d'un composant. */
export const COMPILE_TIMEOUT_MS = 20_000;

const COMPONENT_NAMESPACE = "open-space-component";
const COMPONENT_ID = "open-space:component";
const TIMEOUT_MESSAGE = "délai de compilation dépassé";
const NO_DEFAULT_MESSAGE = "le composant n'a pas d'export par défaut";

/** Marque une erreur de résolution refusée par le plugin (`detail.module` : spécificateur écrit). */
interface RefusedImport {
  refusedImport: string;
}

const isRefused = (detail: unknown): detail is RefusedImport =>
  typeof detail === "object" && detail !== null && "refusedImport" in detail;

/**
 * Entrée générée : crée son conteneur et y monte l'export par défaut du composant, sous une limite
 * d'erreur qui affiche le message dans le cadre. Le CSS généré est injecté dans la page.
 */
function entrySource(css: string): string {
  // `<` échappé : le CSS ne peut pas écrire `</style` ni `</script` dans le bundle.
  const cssLiteral = JSON.stringify(css).replace(/</g, "\\u003c");
  return `
import { Component, createElement } from "react";
import { createRoot } from "react-dom/client";
import App from "${COMPONENT_ID}";

// Le script s'exécute dans le \`<head>\` (srcdoc : doctype, CSP, script) : \`body\` n'existe pas encore.
// On monte dans \`body\` s'il existe, sinon dans \`documentElement\` (toujours présent) : le navigateur place alors le conteneur avant \`body\`.
const root = document.body || document.documentElement;
const style = document.createElement("style");
style.textContent = ${cssLiteral};
root.appendChild(style);

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error === null) return this.props.children;
    const error = this.state.error;
    const text = error && error.message ? error.message : String(error);
    return createElement("pre", { role: "alert", style: { whiteSpace: "pre-wrap", color: "#b91c1c", padding: "1rem" } }, "Erreur : " + text);
  }
}

const container = document.createElement("div");
container.id = "root";
root.appendChild(container);
createRoot(container).render(createElement(ErrorBoundary, null, createElement(App)));
`;
}

/**
 * Plugin de résolution : le composant de l'utilisateur (source en mémoire, jamais lue sur le disque)
 * ne peut importer que la liste fermée des bibliothèques, résolues depuis l'installation du bridge.
 * Tout le reste (relatif, absolu, `node:`, URL, autre paquet) est refusé, sans aucun accès disque.
 */
function componentPlugin(source: string, language: ComponentLanguage, resolveDir: string): Plugin {
  return {
    name: "open-space-component",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.path === COMPONENT_ID && args.namespace !== COMPONENT_NAMESPACE) {
          return { path: COMPONENT_ID, namespace: COMPONENT_NAMESPACE };
        }
        // Bibliothèques embarquées (et le code généré) : résolution habituelle d'esbuild.
        if (args.namespace !== COMPONENT_NAMESPACE) return undefined;
        const refused: RefusedImport = { refusedImport: args.path };
        if (!isComponentModule(args.path)) {
          return {
            errors: [{ text: `importation non prise en charge : ${args.path}`, detail: refused }],
          };
        }
        const resolved = await build.resolve(args.path, { kind: args.kind, resolveDir });
        return resolved.errors.length > 0
          ? {
              errors: [{ text: `importation non prise en charge : ${args.path}`, detail: refused }],
            }
          : { path: resolved.path, sideEffects: resolved.sideEffects };
      });
      build.onLoad({ filter: /.*/, namespace: COMPONENT_NAMESPACE }, () => ({
        contents: source,
        loader: language,
      }));
    },
  };
}

/** Première erreur d'esbuild, traduite en échec présentable (ni chemin, ni source). */
function failureFrom(errors: readonly Message[]): ComponentCompilation {
  const first = errors[0];
  if (first === undefined)
    return { ok: false, reason: "compile_error", message: "compilation impossible" };
  if (isRefused(first.detail)) {
    return { ok: false, reason: "unsupported_import", module: first.detail.refusedImport };
  }
  const missingDefault = /No matching export .* for import "default"/.test(first.text);
  return {
    ok: false,
    reason: "compile_error",
    message: missingDefault
      ? NO_DEFAULT_MESSAGE
      : formatCompileMessage({
          ...(first.location ? { line: first.location.line, column: first.location.column } : {}),
          text: first.text,
        }),
  };
}

export interface EsbuildComponentCompilerOptions {
  /** Délai de compilation (millisecondes) ; 20 s par défaut. */
  timeoutMs?: number;
}

/**
 * Compile un composant React avec esbuild, localement : bundle IIFE navigateur minifié, React et les
 * bibliothèques admises embarqués, Tailwind généré à partir des classes du composant.
 *
 * Confinement : la source arrive en mémoire (jamais relue sur le disque), `tsconfigRaw` vide empêche
 * toute lecture de `tsconfig.json`, le dossier de résolution est celui du bridge et les importations
 * se limitent à `REACT_COMPONENT_MODULES`. Esbuild n'ouvre aucune connexion réseau.
 */
export class EsbuildComponentCompiler implements ComponentCompiler {
  private readonly timeoutMs: number;

  constructor(options: EsbuildComponentCompilerOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? COMPILE_TIMEOUT_MS;
  }

  async compile(input: ComponentCompileInput): Promise<ComponentCompilation> {
    const { source, language, signal } = input;
    signal.throwIfAborted();
    // Un seul délai pour tout (Tailwind, `context()`, construction), armé avant le premier travail ;
    // `inner` interrompt les étapes suivantes (annulation de l'appelant ou délai).
    const inner = new AbortController();
    let ctx: BuildContext | undefined;
    let timer: NodeJS.Timeout | undefined;
    const stop = () => {
      inner.abort();
      void ctx?.cancel();
    };
    signal.addEventListener("abort", stop, { once: true });
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => {
        stop();
        resolve("timeout");
      }, this.timeoutMs);
    });
    const work = this.build(source, language, inner.signal, (built) => (ctx = built));
    work.catch(() => undefined); // L'issue de `work` après un délai n'intéresse plus personne.
    try {
      const outcome = await Promise.race([work, timedOut]);
      signal.throwIfAborted();
      if (outcome === "timeout") {
        return { ok: false, reason: "compile_error", message: TIMEOUT_MESSAGE };
      }
      return outcome.ok ? { ok: true, bundle: await escapeHtmlComments(outcome.bundle) } : outcome;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      await ctx?.dispose();
    }
  }

  private async build(
    source: string,
    language: ComponentLanguage,
    signal: AbortSignal,
    onContext: (ctx: BuildContext) => void,
  ): Promise<ComponentCompilation> {
    const resolveDir = librariesResolveDir();
    let css: string;
    try {
      css = await tailwindCssFor(source);
    } catch (error) {
      if (error instanceof TailwindOutputTooLarge) {
        return { ok: false, reason: "compile_error", message: error.message };
      }
      throw error;
    }
    signal.throwIfAborted();
    const ctx = await context({
      stdin: { contents: entrySource(css), resolveDir, sourcefile: "entree.js", loader: "js" },
      plugins: [componentPlugin(source, language, resolveDir)],
      bundle: true,
      format: "iife",
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      minify: true,
      legalComments: "none",
      define: { "process.env.NODE_ENV": '"production"' },
      tsconfigRaw: {},
      write: false,
      logLevel: "silent",
    });
    onContext(ctx);
    // Annulé pendant `context()` : l'écouteur de l'appelant n'avait pas encore le contexte à annuler.
    signal.throwIfAborted();
    return ctx.rebuild().then(ok, failed);
  }
}

/**
 * Esbuild échappe déjà `</script` dans les chaînes et les expressions régulières, mais pas `<!--`.
 * Dans une chaîne, un modèle ou une expression régulière, `<\!--` vaut `<!--` : on l'écrit ainsi,
 * puis on vérifie que le script reste valide (ailleurs, par exemple avec le drapeau `u` d'une
 * expression régulière, l'échappement est invalide : le bundle reste tel quel et le cas d'usage le refuse).
 */
async function escapeHtmlComments(bundle: string): Promise<string> {
  if (!bundle.includes("<!--")) return bundle;
  const escaped = bundle.replaceAll("<!--", "<\\!--");
  try {
    await transform(escaped, { loader: "js", logLevel: "silent" });
    return escaped;
  } catch {
    return bundle;
  }
}

function ok(result: { outputFiles?: Array<{ text: string }> }): ComponentCompilation {
  const bundle = result.outputFiles?.[0]?.text;
  return bundle === undefined
    ? { ok: false, reason: "compile_error", message: "compilation impossible" }
    : { ok: true, bundle };
}

function failed(error: unknown): ComponentCompilation {
  const errors = (error as Partial<BuildFailure>).errors;
  if (!Array.isArray(errors)) throw error;
  return failureFrom(errors);
}

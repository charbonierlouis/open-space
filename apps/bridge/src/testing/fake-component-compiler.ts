import type {
  ComponentCompilation,
  ComponentCompiler,
  ComponentCompileInput,
} from "../application/ports/component-compiler";

/**
 * Faux compilateur : enregistre les demandes ; le résultat est réglable, et `hold()` met les
 * compilations en attente (jusqu'à `releaseAll()`) pour tester l'annulation.
 */
export class FakeComponentCompiler implements ComponentCompiler {
  readonly inputs: ComponentCompileInput[] = [];
  outcome: ComponentCompilation = { ok: true, bundle: "(function(){})();" };
  private held = false;
  private readonly waiting: Array<() => void> = [];

  hold(on = true): void {
    this.held = on;
  }

  /** Nombre de compilations en attente. */
  get pending(): number {
    return this.waiting.length;
  }

  releaseAll(): void {
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  async compile(input: ComponentCompileInput): Promise<ComponentCompilation> {
    this.inputs.push(input);
    if (this.held) await new Promise<void>((resolve) => this.waiting.push(resolve));
    return this.outcome;
  }
}

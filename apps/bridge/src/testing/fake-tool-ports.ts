import type { Hasher } from "../application/ports/hasher";
import type { LinkDecision, LocalConsent } from "../application/ports/local-consent";
import type { ProgramResolver } from "../application/ports/program-resolver";
import type { ToolApprovalRegistry } from "../application/ports/tool-approval-registry";
import type { LinkPrompt } from "../domain/tools/link-prompt";

/** Hachage déterministe sans `node:crypto` (le vrai SHA-256 est un adapter) : 32 caractères hexadécimaux. */
export class FakeHasher implements Hasher {
  sha256Hex(text: string): string {
    let a = 5381;
    let b = 52711;
    for (let i = 0; i < text.length; i += 1) {
      a = (a * 33) ^ text.charCodeAt(i);
      b = (b * 31 + text.charCodeAt(i)) | 0;
    }
    const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
    return `${hex(a)}${hex(b)}${hex(a ^ b)}${hex(a + b)}`;
  }
}

/** Résolveur de programmes : table nom → chemin absolu. */
export class FakeProgramResolver implements ProgramResolver {
  /** Chemins absolus d'exécutables existants (`isExecutableFile`). */
  readonly files = new Set<string>();

  constructor(private readonly programs: Record<string, string> = {}) {}

  addFile(...paths: string[]): this {
    for (const file of paths) this.files.add(file);
    return this;
  }

  isExecutableFile(absolutePath: string): boolean {
    return this.files.has(absolutePath);
  }

  set(program: string, path: string): this {
    this.programs[program] = path;
    return this;
  }

  resolve(program: string): string | null {
    return this.programs[program] ?? null;
  }
}

export class FakeToolApprovalRegistry implements ToolApprovalRegistry {
  readonly approvals = new Map<string, string>();
  /** Si défini, `approve` lève cette erreur (disque plein, droits…). */
  failOnApprove: unknown;

  approvedFingerprint(toolId: string): string | undefined {
    return this.approvals.get(toolId);
  }

  approve(toolId: string, fingerprint: string): void {
    if (this.failOnApprove !== undefined) throw this.failOnApprove;
    this.approvals.set(toolId, fingerprint);
  }
}

/** Consentement local piloté à la main : le test répond aux demandes affichées, dans l'ordre. */
export class FakeLocalConsent implements LocalConsent {
  interactive = true;
  /** Demandes affichées (une à la fois : la suivante n'est affichée qu'après la réponse). */
  readonly asked: LinkPrompt[] = [];
  private readonly waiting: Array<(decision: LinkDecision) => void> = [];
  private readonly rejecters: Array<(error: unknown) => void> = [];

  ask(prompt: LinkPrompt, signal: AbortSignal): Promise<LinkDecision> {
    this.asked.push(prompt);
    return new Promise<LinkDecision>((resolve, reject) => {
      this.waiting.push(resolve);
      this.rejecters.push(reject);
      signal.addEventListener("abort", () => resolve({ approved: false }), { once: true });
    });
  }

  /** Réponse de l'utilisateur à la plus ancienne demande affichée. */
  answer(decision: LinkDecision): void {
    this.rejecters.shift();
    const resolve = this.waiting.shift();
    if (!resolve) throw new Error("aucune demande en attente");
    resolve(decision);
  }

  /** Échec de la saisie (terminal fermé…) pour la plus ancienne demande. */
  fail(error: unknown): void {
    this.waiting.shift();
    const reject = this.rejecters.shift();
    if (!reject) throw new Error("aucune demande en attente");
    reject(error);
  }
}

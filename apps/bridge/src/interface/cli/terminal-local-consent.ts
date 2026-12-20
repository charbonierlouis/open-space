import { createInterface, type Interface } from "node:readline";
import { Writable, type Readable } from "node:stream";
import type { LinkDecision, LocalConsent } from "../../application/ports/local-consent";
import {
  preregisteredOAuthClient,
  type PreregisteredOAuthClient,
} from "../../domain/tools/oauth/preregistered-client";
import {
  environmentCredential,
  headerCredential,
  MAX_ENVIRONMENT_VARIABLES,
  type TypedCredential,
} from "../../domain/tools/credential";
import { CLEAR_STORED_CREDENTIAL_INPUT, type LinkPrompt } from "../../domain/tools/link-prompt";

type TerminalInput = Readable & { isTTY?: boolean };
type TerminalOutput = Writable & { isTTY?: boolean; columns?: number };

export interface TerminalLocalConsentOptions {
  input?: TerminalInput;
  output?: TerminalOutput;
  /** Force l'état interactif (tests) ; par défaut : entrée ET sortie sont des terminaux. */
  interactive?: boolean;
  /** Délai sans réponse à une question avant abandon (refus) ; 120 s par défaut. */
  timeoutMs?: number;
  /** Saisie ignorée juste après l'affichage de la demande (frappe d'avance) ; 300 ms par défaut. */
  ignoreInputMs?: number;
}

export const DEFAULT_CONSENT_TIMEOUT_MS = 120_000;
export const DEFAULT_IGNORE_INPUT_MS = 300;

const MAX_ATTEMPTS = 3;
const YES = /^(?:oui|o|yes|y)$/i;
/** Geste d'effacement de la clé rangée (résultat interne des saisies). */
const CLEAR = Symbol("clear");

/** Lecture ligne à ligne : les lignes reçues avant la question suivante ne sont pas perdues. */
class LineReader {
  private readonly lines: string[] = [];
  private readonly waiting: Array<(line: string | null) => void> = [];
  private closed = false;

  /** Lignes reçues avant cet instant (ms, `Date.now`) : ignorées (frappe d'avance). */
  private ignoreUntil = 0;

  constructor(rl: Interface) {
    rl.on("line", (line) => {
      if (Date.now() < this.ignoreUntil) return;
      const waiter = this.waiting.shift();
      if (waiter) waiter(line);
      else this.lines.push(line);
    });
    rl.on("close", () => {
      this.closed = true;
      for (const waiter of this.waiting.splice(0)) waiter(null);
    });
  }

  ignoreFor(ms: number): void {
    this.lines.length = 0;
    this.ignoreUntil = Date.now() + ms;
  }

  next(): Promise<string | null> {
    const line = this.lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (this.closed) return Promise.resolve(null);
    return new Promise((resolve) => this.waiting.push(resolve));
  }
}

/**
 * Consentement local dans le terminal du bridge (`readline`). La demande est affichée telle que le
 * domaine l'a préparée (texte déjà neutralisé) ; le refus est la réponse par défaut ; la clé et les
 * variables secrètes sont saisies SANS écho et ne sont jamais réaffichées ni journalisées. Sans
 * terminal interactif, aucune demande ne peut être affichée (`interactive` est faux).
 */
export class TerminalLocalConsent implements LocalConsent {
  readonly interactive: boolean;
  private readonly input: TerminalInput;
  private readonly output: TerminalOutput;
  private readonly terminal: boolean;
  private readonly timeoutMs: number;
  private readonly ignoreInputMs: number;

  constructor(options: TerminalLocalConsentOptions = {}) {
    this.input = options.input ?? process.stdin;
    this.output = options.output ?? process.stdout;
    this.terminal = Boolean(this.input.isTTY && this.output.isTTY);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_CONSENT_TIMEOUT_MS;
    this.ignoreInputMs = options.ignoreInputMs ?? DEFAULT_IGNORE_INPUT_MS;
    this.interactive = options.interactive ?? this.terminal;
  }

  async ask(prompt: LinkPrompt, signal: AbortSignal): Promise<LinkDecision> {
    const refused: LinkDecision = { approved: false };
    if (signal.aborted) return refused;

    // Passerelle entre readline et la sortie : coupée pendant une saisie masquée (pas d'écho).
    let muted = false;
    const output = this.output;
    const gate = new Writable({
      write(chunk, encoding, done) {
        if (!muted) output.write(chunk, encoding as BufferEncoding);
        done();
      },
    });
    Object.defineProperty(gate, "columns", { get: () => output.columns });
    const rl = createInterface({
      input: this.input,
      output: gate,
      terminal: this.terminal,
      historySize: 0,
    });
    const reader = new LineReader(rl);
    let timedOut = false;
    const stop = () => rl.close();
    signal.addEventListener("abort", stop, { once: true });
    rl.on("SIGINT", stop);

    const say = (line: string) => void this.output.write(`${line}\n`);
    const question = async (text: string, masked = false): Promise<string | null> => {
      rl.setPrompt(text);
      rl.prompt();
      muted = masked;
      // Délai par question : sans réponse, la demande est abandonnée (refus).
      const timer = setTimeout(() => {
        timedOut = true;
        rl.close();
      }, this.timeoutMs);
      const line = await reader.next();
      clearTimeout(timer);
      muted = false;
      if (masked && this.terminal) this.output.write("\n");
      return line;
    };

    const decide = async (): Promise<LinkDecision> => {
      say("");
      reader.ignoreFor(this.ignoreInputMs);
      say(prompt.title);
      for (const line of prompt.lines) say(line);
      for (const warning of prompt.warnings) say(`  Avertissement : ${warning}`);
      const answer = await question(
        prompt.question ?? "Relier cet outil ? (oui/non, non par défaut) : ",
      );
      if (answer === null || !YES.test(answer.trim())) return refused;
      if (prompt.collects === "oauth_client") {
        const oauthClient = await this.askOAuthClient(question, say);
        return oauthClient === null ? refused : { approved: true, oauthClient };
      }
      const credential =
        prompt.collects === "access_key"
          ? await this.askAccessKey(question, say, prompt.storedCredential === true)
          : prompt.collects === "environment"
            ? await this.askEnvironment(question, say, prompt.storedCredential === true)
            : undefined;
      if (credential === null) return refused;
      if (credential === CLEAR) return { approved: true, clearCredential: true };
      return credential === undefined ? { approved: true } : { approved: true, credential };
    };

    try {
      const decision = await decide();
      if (timedOut) {
        say("Délai dépassé : demande abandonnée, relancez la liaison depuis l'application.");
        return { approved: false, reason: "timeout" };
      }
      return decision;
    } finally {
      signal.removeEventListener("abort", stop);
      rl.close();
    }
  }

  /**
   * Client OAuth préenregistré (#286) : identifiant en clair (ce n'est pas un secret), secret masqué
   * (Entrée : client public). `null` = abandon (refus).
   */
  private async askOAuthClient(
    question: (text: string, masked?: boolean) => Promise<string | null>,
    say: (line: string) => void,
  ): Promise<PreregisteredOAuthClient | null> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const clientId = await question("Identifiant client : ");
      if (clientId === null) return null;
      const secret = await question("Secret client (saisie masquée, Entrée = aucun) : ", true);
      if (secret === null) return null;
      const result = preregisteredOAuthClient(clientId, secret);
      if (result.ok) return result.client;
      say(`  Saisie invalide : ${result.message}.`);
    }
    return null;
  }

  /** Clé d'un connecteur distant : `null` = abandon (refus), `undefined` = accord sans clé. */
  private async askAccessKey(
    question: (text: string, masked?: boolean) => Promise<string | null>,
    say: (line: string) => void,
    storedCredential = false,
  ): Promise<TypedCredential | typeof CLEAR | undefined | null> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const header = await question("En-tête de la clé (Entrée = Authorization: Bearer) : ");
      if (header === null) return null;
      const empty = storedCredential
        ? `garder la clé rangée, ${CLEAR_STORED_CREDENTIAL_INPUT} = la supprimer`
        : "aucune clé";
      const key = await question(`Clé d'accès (saisie masquée, Entrée = ${empty}) : `, true);
      if (key === null) return null;
      if (storedCredential && key.trim() === CLEAR_STORED_CREDENTIAL_INPUT) return CLEAR;
      if (key.trim() === "") return undefined;
      const result = headerCredential(header, key);
      if (result.ok) return result.credential;
      say(`  Saisie invalide : ${result.message}.`);
    }
    return null;
  }

  /** Variables d'environnement secrètes d'une commande locale (Entrée sur le nom : terminé). */
  private async askEnvironment(
    question: (text: string, masked?: boolean) => Promise<string | null>,
    say: (line: string) => void,
    storedCredential = false,
  ): Promise<TypedCredential | typeof CLEAR | undefined | null> {
    const entries: Array<[string, string]> = [];
    let invalid = 0;
    while (entries.length < MAX_ENVIRONMENT_VARIABLES && invalid < MAX_ATTEMPTS) {
      const clear = storedCredential && entries.length === 0;
      const name = await question(
        `Variable d'environnement secrète à fournir (nom, Entrée pour terminer${
          clear ? `, ${CLEAR_STORED_CREDENTIAL_INPUT} pour supprimer la clé rangée` : ""
        }) : `,
      );
      if (name === null) return null;
      if (name.trim() === "") break;
      if (clear && name.trim() === CLEAR_STORED_CREDENTIAL_INPUT) return CLEAR;
      const value = await question(`Valeur de ${name.trim()} (saisie masquée) : `, true);
      if (value === null) return null;
      const result = environmentCredential([[name.trim(), value]]);
      if (!result.ok) {
        invalid += 1;
        say(`  Saisie invalide : ${result.message}.`);
        continue;
      }
      entries.push([name.trim(), value]);
    }
    if (invalid >= MAX_ATTEMPTS) return null;
    const result = environmentCredential(entries);
    return result.ok ? result.credential : null;
  }
}

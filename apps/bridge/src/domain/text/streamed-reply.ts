import { neutralizeControlCharacters } from "./neutralize";

/** Morceau de réponse à émettre. */
export interface ReplyDelta {
  seq: number;
  text: string;
}

/**
 * Unités insécables : un marqueur `[U+XXXX]` entier ou un point de code (jamais une moitié de paire
 * de substitution). Sert à découper et à couper sans abîmer le texte neutralisé.
 */
const UNIT = /\[U\+[0-9A-F]{4,}\]|[\s\S]/gu;

/** Blanc isolé (jamais un marqueur `[U+XXXX]`). */
const BLANK = /^\s$/u;

/**
 * Réponse d'un modèle en construction : neutralise son texte (`[U+XXXX]`, sauf `\n`), le découpe en
 * morceaux d'au plus `maxDelta` (numérotés depuis 0, sans trou) et le coupe à `maxReply`
 * (`truncated`). La concaténation des morceaux émis est exactement `text`. Les blancs de fin sont
 * retenus jusqu'au morceau suivant et jetés à la fin : `text` n'a jamais de blanc final, et les
 * morceaux émis en sont toujours un préfixe.
 */
export class StreamedReply {
  private reply = "";
  /** Blancs reçus après le dernier texte visible : émis seulement si du texte les suit. */
  private held = "";
  private nextSeq = 0;
  private cut = false;

  constructor(
    private readonly maxReply: number,
    private readonly maxDelta: number,
  ) {}

  get text(): string {
    return this.reply;
  }

  /** Vrai dès qu'un texte a été écarté faute de place. */
  get truncated(): boolean {
    return this.cut;
  }

  /** Ajoute du texte brut du modèle ; rend les morceaux à émettre (aucun une fois la réponse coupée). */
  push(raw: string): ReplyDelta[] {
    if (this.cut || raw === "") return [];
    const units = neutralizeControlCharacters(raw, { keepNewlines: true }).match(UNIT) ?? [];
    const deltas: ReplyDelta[] = [];
    let chunk = "";
    const flush = () => {
      if (chunk !== "") deltas.push({ seq: this.nextSeq++, text: chunk });
      chunk = "";
    };
    for (const unit of units) {
      if (this.reply.length + this.held.length + unit.length > this.maxReply) {
        this.cut = true;
        this.held = "";
        break;
      }
      if (BLANK.test(unit)) {
        this.held += unit;
        continue;
      }
      for (const part of (this.held + unit).match(UNIT) ?? []) {
        if (chunk.length + part.length > this.maxDelta) flush();
        chunk += part;
        this.reply += part;
      }
      this.held = "";
    }
    flush();
    return deltas;
  }
}

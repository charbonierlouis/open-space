import { MAX_CEO_DELTA_LENGTH } from "./ceo-chat-limits";
import { MAX_CEO_REPLY_LENGTH } from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../../text/neutralize";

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

/**
 * Réponse du CEO en construction : neutralise le texte du modèle (`[U+XXXX]`, sauf `\n`), le
 * découpe en morceaux d'au plus `MAX_CEO_DELTA_LENGTH` (numérotés depuis 0, sans trou) et le coupe à
 * `MAX_CEO_REPLY_LENGTH` (`truncated`). La concaténation des morceaux émis est exactement `text`.
 */
export class CeoReplyBuilder {
  private reply = "";
  private nextSeq = 0;
  private cut = false;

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
      if (this.reply.length + unit.length > MAX_CEO_REPLY_LENGTH) {
        this.cut = true;
        break;
      }
      if (chunk.length + unit.length > MAX_CEO_DELTA_LENGTH) flush();
      chunk += unit;
      this.reply += unit;
    }
    flush();
    return deltas;
  }
}

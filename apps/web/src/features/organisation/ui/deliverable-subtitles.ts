export interface SubtitleCue {
  /** « H:MM:SS ». */
  readonly start: string;
  readonly end: string;
  /** Texte brut (balisage retiré), lignes séparées par « \n ». */
  readonly text: string;
}

export interface Subtitles {
  readonly cues: readonly SubtitleCue[];
  readonly truncated: boolean;
}

/** Répliques affichées au plus. */
export const MAX_SUBTITLE_CUES = 2000;

const TIME = String.raw`(?:(\d+):)?(\d{1,2}):(\d{2})[.,]\d{1,3}`;
const TIMING = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}`);
const TAGS = /<[^>]*>/g;

const clock = (hours: string | undefined, minutes: string, seconds: string): string =>
  `${Number(hours ?? 0)}:${minutes.padStart(2, "0")}:${seconds}`;

/** Répliques d'un fichier `.srt` ou `.vtt`, sous forme de texte brut (jamais de balisage). */
export function parseSubtitles(source: string): Subtitles {
  const cues: SubtitleCue[] = [];
  let truncated = false;
  for (const block of source.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/)) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => line.includes("-->"));
    const match = at === -1 ? null : TIMING.exec(lines[at] ?? "");
    if (!match) continue;
    if (cues.length >= MAX_SUBTITLE_CUES) {
      truncated = true;
      break;
    }
    const text = lines
      .slice(at + 1)
      .join("\n")
      .replace(TAGS, "")
      .trim();
    cues.push({
      start: clock(match[1], match[2] ?? "0", match[3] ?? "00"),
      end: clock(match[4], match[5] ?? "0", match[6] ?? "00"),
      text,
    });
  }
  return { cues, truncated };
}

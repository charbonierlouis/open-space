import { describe, expect, it } from "vitest";
import { parseSubtitles } from "./deliverable-subtitles";

const SRT = `1
00:00:01,000 --> 00:00:03,500
Bonjour à tous.

2
00:00:04,000 --> 00:00:06,000
<i>Bienvenue</i> dans la démo.
Deuxième ligne.
`;

describe("parseSubtitles", () => {
  it("lit un fichier .srt en liste horodatée", () => {
    expect(parseSubtitles(SRT)).toEqual({
      cues: [
        { start: "0:00:01", end: "0:00:03", text: "Bonjour à tous." },
        { start: "0:00:04", end: "0:00:06", text: "Bienvenue dans la démo.\nDeuxième ligne." },
      ],
      truncated: false,
    });
  });

  it("lit un fichier .vtt : en-tête, notes, identifiants, minutes seules", () => {
    const vtt = `WEBVTT

NOTE un commentaire

intro
00:01.000 --> 00:02.000 align:start
Salut

01:02:03.456 --> 01:02:05.000
Fin`;
    expect(parseSubtitles(vtt).cues).toEqual([
      { start: "0:00:01", end: "0:00:02", text: "Salut" },
      { start: "1:02:03", end: "1:02:05", text: "Fin" },
    ]);
  });

  it("accepte CRLF et neutralise le balisage : le texte reste du texte brut", () => {
    const cues = parseSubtitles(
      "1\r\n00:00:01,000 --> 00:00:02,000\r\n<script>x</script>\r\n",
    ).cues;
    expect(cues[0]?.text).toBe("x");
  });

  it("un bloc sans horodatage valide est ignoré", () => {
    expect(
      parseSubtitles("1\nn'importe quoi\n\n2\n00:00:01,000 --> 00:00:02,000\nok").cues,
    ).toEqual([{ start: "0:00:01", end: "0:00:02", text: "ok" }]);
  });

  it("borne le nombre de répliques", () => {
    const many = Array.from(
      { length: 3000 },
      (_, i) => `${i + 1}\n00:00:01,000 --> 00:00:02,000\nligne ${i}`,
    ).join("\n\n");
    const result = parseSubtitles(many);
    expect(result.cues).toHaveLength(2000);
    expect(result.truncated).toBe(true);
  });

  it("texte vide : aucune réplique", () => {
    expect(parseSubtitles("")).toEqual({ cues: [], truncated: false });
  });
});

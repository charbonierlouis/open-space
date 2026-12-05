import { describe, expect, it } from "vitest";
import { MAX_DELIVERABLE_TITLE_LENGTH, MAX_DELIVERABLES_PER_TASK } from "@open-space/shared/domain";
import { DeliverableLedger } from "./deliverable-ledger";

/** Mesure : tout fichier fait 10 octets. */
const everyFile = () => 10;

describe("DeliverableLedger", () => {
  it("vide : aucun livrable, rien de tronqué", () => {
    expect(new DeliverableLedger().report(everyFile)).toEqual({
      deliverables: [],
      truncated: false,
    });
  });

  it("un fichier créé a son nom pour titre et l'origine `created`", () => {
    const ledger = new DeliverableLedger();
    ledger.noteCreated("docs/plan.md");
    expect(ledger.report(() => 42).deliverables).toEqual([
      { path: "docs/plan.md", title: "plan.md", bytes: 42, origin: "created" },
    ]);
  });

  it("un fichier déclaré porte son titre", () => {
    const ledger = new DeliverableLedger();
    ledger.declare("maquette.html", "Maquette de l'accueil");
    expect(ledger.report(everyFile).deliverables).toEqual([
      { path: "maquette.html", title: "Maquette de l'accueil", bytes: 10, origin: "declared" },
    ]);
  });

  it("dédoublonne par chemin : `declared` l'emporte sur `created`, dans les deux ordres", () => {
    const first = new DeliverableLedger();
    first.noteCreated("a.md");
    first.declare("a.md", "Titre");
    const second = new DeliverableLedger();
    second.declare("a.md", "Titre");
    second.noteCreated("a.md");
    for (const ledger of [first, second]) {
      expect(ledger.report(everyFile).deliverables).toEqual([
        { path: "a.md", title: "Titre", bytes: 10, origin: "declared" },
      ]);
    }
  });

  it("la dernière déclaration fixe le titre", () => {
    const ledger = new DeliverableLedger();
    ledger.declare("a.md", "Premier");
    ledger.declare("a.md", "Second");
    expect(ledger.report(everyFile).deliverables[0]?.title).toBe("Second");
    ledger.declare("a.md");
    expect(ledger.report(everyFile).deliverables[0]?.title).toBe("a.md");
  });

  it("un même fichier créé deux fois n'apparaît qu'une fois", () => {
    const ledger = new DeliverableLedger();
    ledger.noteCreated("a.md");
    ledger.noteCreated("a.md");
    expect(ledger.report(everyFile).deliverables).toHaveLength(1);
  });

  it("ordre : les déclarés d'abord, puis les créés dans l'ordre de création", () => {
    const ledger = new DeliverableLedger();
    ledger.noteCreated("c1.md");
    ledger.noteCreated("c2.md");
    ledger.declare("d1.md", "D1");
    ledger.noteCreated("d2.md");
    ledger.declare("d2.md", "D2");
    expect(ledger.report(everyFile).deliverables.map((d) => d.path)).toEqual([
      "d1.md",
      "d2.md",
      "c1.md",
      "c2.md",
    ]);
  });

  it("neutralise les caractères de contrôle et de direction du titre", () => {
    const ledger = new DeliverableLedger();
    ledger.declare("a.md", "Re\u202Eport\nfinal");
    expect(ledger.report(everyFile).deliverables[0]?.title).toBe("Re[U+202E]port[U+000A]final");
  });

  it("neutralise aussi le nom de fichier utilisé comme titre", () => {
    const ledger = new DeliverableLedger();
    ledger.noteCreated("dossier/a\u202Eb.md");
    expect(ledger.report(everyFile).deliverables[0]?.title).toBe("a[U+202E]b.md");
  });

  it("coupe le titre à la longueur maximale, sans casser un caractère", () => {
    const ledger = new DeliverableLedger();
    ledger.declare("a.md", "é".repeat(MAX_DELIVERABLE_TITLE_LENGTH + 10));
    expect(ledger.report(everyFile).deliverables[0]?.title).toHaveLength(
      MAX_DELIVERABLE_TITLE_LENGTH,
    );
    ledger.declare("b.md", "😀".repeat(MAX_DELIVERABLE_TITLE_LENGTH));
    const title = ledger.report(everyFile).deliverables.find((d) => d.path === "b.md")?.title;
    expect(title).toBe("😀".repeat(MAX_DELIVERABLE_TITLE_LENGTH / 2));
  });

  it("un titre vide ou d'espaces retombe sur le nom du fichier", () => {
    const ledger = new DeliverableLedger();
    ledger.declare("a.md", "   ");
    expect(ledger.report(everyFile).deliverables[0]?.title).toBe("a.md");
  });

  it("omet les fichiers que la mesure ne retrouve plus", () => {
    const ledger = new DeliverableLedger();
    ledger.noteCreated("garde.md");
    ledger.noteCreated("disparu.md");
    ledger.declare("disparu2.md", "X");
    const report = ledger.report((path) => (path === "garde.md" ? 5 : null));
    expect(report.deliverables.map((d) => d.path)).toEqual(["garde.md"]);
    expect(report.truncated).toBe(false);
  });

  it("tronque à MAX_DELIVERABLES_PER_TASK et le signale", () => {
    const ledger = new DeliverableLedger();
    for (let i = 0; i < MAX_DELIVERABLES_PER_TASK + 3; i += 1) ledger.noteCreated(`f${i}.md`);
    const report = ledger.report(everyFile);
    expect(report.deliverables).toHaveLength(MAX_DELIVERABLES_PER_TASK);
    expect(report.deliverables[0]?.path).toBe("f0.md");
    expect(report.truncated).toBe(true);
  });

  it("pile MAX_DELIVERABLES_PER_TASK : pas de troncature", () => {
    const ledger = new DeliverableLedger();
    for (let i = 0; i < MAX_DELIVERABLES_PER_TASK; i += 1) ledger.noteCreated(`f${i}.md`);
    expect(ledger.report(everyFile).truncated).toBe(false);
  });

  it("la troncature compte après le retrait des fichiers disparus", () => {
    const ledger = new DeliverableLedger();
    for (let i = 0; i < MAX_DELIVERABLES_PER_TASK + 1; i += 1) ledger.noteCreated(`f${i}.md`);
    const report = ledger.report((path) => (path === "f0.md" ? null : 1));
    expect(report.deliverables).toHaveLength(MAX_DELIVERABLES_PER_TASK);
    expect(report.truncated).toBe(false);
  });

  it("borne la mémoire : au-delà du suivi maximal, la liste est signalée tronquée", () => {
    const ledger = new DeliverableLedger();
    for (let i = 0; i < 1_000; i += 1) ledger.noteCreated(`f${i}.md`);
    const report = ledger.report(everyFile);
    expect(report.deliverables).toHaveLength(MAX_DELIVERABLES_PER_TASK);
    expect(report.truncated).toBe(true);
  });

  describe("écritures en cours (Write)", () => {
    it("un Write dont la cible n'existait pas devient `created` quand son résultat est sans erreur", () => {
      const ledger = new DeliverableLedger();
      ledger.watchWrite("tu1", "a.md");
      expect(ledger.report(everyFile).deliverables).toEqual([]);
      ledger.settleWrite("tu1", false);
      expect(ledger.report(everyFile).deliverables.map((d) => d.path)).toEqual(["a.md"]);
    });

    it("un Write en erreur ne produit rien", () => {
      const ledger = new DeliverableLedger();
      ledger.watchWrite("tu1", "a.md");
      ledger.settleWrite("tu1", true);
      expect(ledger.report(everyFile).deliverables).toEqual([]);
    });

    it("un résultat sans écriture suivie est ignoré, et chaque écriture ne se règle qu'une fois", () => {
      const ledger = new DeliverableLedger();
      ledger.settleWrite("inconnu", false);
      ledger.watchWrite("tu1", "a.md");
      ledger.settleWrite("tu1", false);
      ledger.declare("a.md", "T");
      ledger.settleWrite("tu1", false);
      expect(ledger.report(everyFile).deliverables).toEqual([
        { path: "a.md", title: "T", bytes: 10, origin: "declared" },
      ]);
    });
  });
});

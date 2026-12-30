import { describe, expect, it } from "vitest";
import { taskFixture } from "../../../testing/organisation-fixtures";
import { ARCHIVE_DELAY_MS, approveTask, archiveCutoff, archivedAt } from "./task";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const END = 1_000 * HOUR;

const done = () => taskFixture({ status: "done", completedAt: END, updatedAt: END });

describe("archivage des tâches terminées (#449)", () => {
  it("le délai est de 24 h", () => {
    expect(ARCHIVE_DELAY_MS).toBe(24 * HOUR);
  });

  it("la validation date la fin de la tâche", () => {
    const result = approveTask(taskFixture({ status: "review" }), END);
    expect(result).toMatchObject({ ok: true, value: { status: "done", completedAt: END } });
  });

  it("terminée depuis 23 h 59 ou 24 h : pas encore archivée", () => {
    expect(archivedAt(done(), END + 24 * HOUR - MINUTE)).toBeNull();
    expect(archivedAt(done(), END + 24 * HOUR)).toBeNull();
  });

  it("terminée depuis 24 h 01 : archivée, à la date de fin plus 24 h", () => {
    expect(archivedAt(done(), END + 24 * HOUR + MINUTE)).toBe(END + 24 * HOUR);
  });

  it("aucun autre statut n'est archivé, même avec une ancienne date de fin", () => {
    for (const status of ["backlog", "todo", "in_progress", "review"] as const) {
      const task = taskFixture({ status, completedAt: END, updatedAt: END });
      expect(archivedAt(task, END + 1_000 * HOUR)).toBeNull();
    }
  });

  it("une modification ultérieure ne repousse pas l'échéance", () => {
    const changed = { ...done(), agentId: null, updatedAt: END + 20 * HOUR };
    expect(archivedAt(changed, END + 25 * HOUR)).toBe(END + 24 * HOUR);
  });

  it("terminée de nouveau : le délai repart de la seconde fin", () => {
    const reopened = taskFixture({ status: "review", completedAt: END });
    const again = approveTask(reopened, END + 48 * HOUR);
    if (!again.ok) throw new Error("validation refusée");
    expect(archivedAt(again.value, END + 71 * HOUR)).toBeNull();
    expect(archivedAt(again.value, END + 73 * HOUR)).toBe(END + 72 * HOUR);
  });

  it("la borne des requêtes est l'instant présent moins le délai", () => {
    expect(archiveCutoff(END + 24 * HOUR)).toBe(END);
  });
});

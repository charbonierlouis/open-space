import { describe, expect, it } from "vitest";
import { routineFixture } from "../../../testing/organisation-fixtures";
import { removalNotice } from "./routine-removal-view";

const named = (id: string, title: string) => routineFixture({ id, title });

describe("removalNotice : prévenir avant de renvoyer ou fermer", () => {
  it("rien à dire sans routine", () => {
    expect(removalNotice([])).toBeNull();
  });

  it("une routine, au singulier", () => {
    expect(removalNotice([named("a", "Rapport hebdo")])).toBe(
      "Sa routine « Rapport hebdo » sera supprimée. Les tâches qu'elle a créées restent dans le tableau.",
    );
  });

  it("plusieurs routines, avec leurs titres", () => {
    expect(removalNotice([named("a", "Rapport hebdo"), named("b", "Veille")])).toBe(
      "Ses 2 routines seront supprimées (Rapport hebdo, Veille). Les tâches qu'elles ont créées restent dans le tableau.",
    );
  });

  it("au-delà de trois titres, abrège", () => {
    const many = ["A", "B", "C", "D", "E"].map((t) => named(t, t));
    expect(removalNotice(many)).toBe(
      "Ses 5 routines seront supprimées (A, B, C et 2 autres). Les tâches qu'elles ont créées restent dans le tableau.",
    );
  });
});

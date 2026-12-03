import {
  MAX_CEO_BRIEF_FIELD_LENGTH as PROTOCOL_FIELD,
  MAX_CEO_TEAM_SIZE as PROTOCOL_TEAM,
  MAX_EVENT_TEXT_LENGTH,
} from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { MAX_CEO_BRIEF_FIELD_LENGTH, MAX_CEO_TEAM_SIZE } from "../domain/ceo-team";
import { MAX_TASK_RESULT_LENGTH } from "../domain/task";

describe("plafonds alignés sur le protocole", () => {
  it("le plafond du résultat d'une tâche égale celui des textes d'événement du bridge", () => {
    expect(MAX_TASK_RESULT_LENGTH).toBe(MAX_EVENT_TEXT_LENGTH);
  });

  it("les bornes de l'équipe du CEO égalent celles de ceo.decide", () => {
    expect(MAX_CEO_TEAM_SIZE).toBe(PROTOCOL_TEAM);
    expect(MAX_CEO_BRIEF_FIELD_LENGTH).toBe(PROTOCOL_FIELD);
  });
});

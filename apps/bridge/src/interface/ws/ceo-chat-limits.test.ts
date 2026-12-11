import { MAX_CEO_DELTA_LENGTH as CONTRACT_DELTA_LENGTH } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { MAX_CEO_DELTA_LENGTH } from "../../domain/ceo/chat/ceo-chat-limits";

describe("bornes de la discussion avec le CEO (#126)", () => {
  it("la copie du domaine reste égale à la borne du contrat (le domaine n'importe pas les contrats)", () => {
    expect(MAX_CEO_DELTA_LENGTH).toBe(CONTRACT_DELTA_LENGTH);
  });
});

import { describe, expect, it } from "vitest";
import {
  supportsCeoChat,
  supportsCeoRoutineProposal,
  supportsCeoRecruitmentProposal,
} from "./protocol-support";

describe("supportsCeoChat", () => {
  it("n'existe qu'à partir de la v17", () => {
    expect(supportsCeoChat(16)).toBe(false);
    expect(supportsCeoChat(17)).toBe(true);
    expect(supportsCeoChat(18)).toBe(true);
  });
});

describe("supportsCeoRoutineProposal", () => {
  it("n'existe qu'à partir de la v30", () => {
    expect(supportsCeoRoutineProposal(29)).toBe(false);
    expect(supportsCeoRoutineProposal(30)).toBe(true);
  });
});

describe("supportsCeoRecruitmentProposal (#301)", () => {
  it("exige la v31", () => {
    expect(supportsCeoRecruitmentProposal(30)).toBe(false);
    expect(supportsCeoRecruitmentProposal(31)).toBe(true);
  });
});

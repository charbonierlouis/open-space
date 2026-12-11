import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { chatDirectory } from "./ceo-chat-directory";

const ceoOffice = officeFixture({ id: "ceo-office", kind: "ceo", name: "Bureau du CEO" });
const studio = officeFixture({ id: "studio", name: "Studio Web" });
const ceo = agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "ceo-office" });
const camille = agentFixture({
  id: "camille",
  name: "Camille",
  role: "Dév front",
  officeId: "studio",
});

describe("chatDirectory : noms des bureaux et agents pour les cartes de proposition", () => {
  const directory = chatDirectory([ceoOffice, studio], {
    "ceo-office": [ceo],
    studio: [camille],
  });

  it("nomme les bureaux et les agents, null quand ils n'existent plus", () => {
    expect(directory.officeName("studio")).toBe("Studio Web");
    expect(directory.agentName("camille")).toBe("Camille");
    expect(directory.officeName("parti")).toBeNull();
    expect(directory.agentName("parti")).toBeNull();
  });

  it("l'équipe proposée par « Modifier » exclut le CEO, avec le bureau de chacun", () => {
    expect(directory.team).toEqual([
      {
        agentId: "camille",
        name: "Camille",
        role: "Dév front",
        officeId: "studio",
        officeName: "Studio Web",
      },
    ]);
  });

  it("un bureau sans agent et une liste absente ne cassent rien", () => {
    expect(chatDirectory([studio], {}).team).toEqual([]);
  });
});

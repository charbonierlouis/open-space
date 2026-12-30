import { TASK_MESSAGE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { isCommandAllowedAt, taskMessageAvailability } from "./command-policy";

describe("message à un agent en tâche", () => {
  it("la commande n'est envoyée qu'à un assistant qui la connaît", () => {
    expect(isCommandAllowedAt("task.message", TASK_MESSAGE_PROTOCOL_VERSION - 1)).toBe(false);
    expect(isCommandAllowedAt("task.message", TASK_MESSAGE_PROTOCOL_VERSION)).toBe(true);
  });

  it.each([
    ["connected", TASK_MESSAGE_PROTOCOL_VERSION, "available"],
    ["connected", TASK_MESSAGE_PROTOCOL_VERSION - 1, "outdated"],
    ["disconnected", null, "offline"],
  ])("%s en v%s : %s", (status, negotiatedProtocolVersion, expected) => {
    expect(taskMessageAvailability({ status, negotiatedProtocolVersion })).toBe(expected);
  });
});

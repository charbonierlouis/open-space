import { AGENT_CHAT_PROTOCOL_VERSION } from "@open-space/shared/domain";

export const supportsAgentChat = (negotiatedProtocolVersion: number): boolean =>
  negotiatedProtocolVersion >= AGENT_CHAT_PROTOCOL_VERSION;

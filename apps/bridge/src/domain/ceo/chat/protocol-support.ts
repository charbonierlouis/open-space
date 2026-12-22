import {
  CEO_CHAT_PROTOCOL_VERSION,
  CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION,
  CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION,
} from "@open-space/shared/domain";

/**
 * `ceo.message` et `ceo.chat_cancel` n'existent que dans une session négociée à partir de la v17 :
 * en dessous, le pair ne les connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsCeoChat(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CEO_CHAT_PROTOCOL_VERSION;
}

/**
 * L'outil `propose_routine` n'est proposé au modèle que si le site annonce au moins la v26 :
 * en dessous, il ne connaît ni `kind: "routine"` ni la carte « Routine proposée ».
 */
export function supportsCeoRoutineProposal(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION;
}

/** L'outil `propose_recruitment` n'est proposé au modèle que si le site annonce au moins la v31. */
export function supportsCeoRecruitmentProposal(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION;
}

import { MAX_CEO_DELTA_LENGTH, MAX_CEO_REPLY_LENGTH } from "@open-space/shared/domain";
import { StreamedReply } from "../../text/streamed-reply";

export type { ReplyDelta } from "../../text/streamed-reply";

/** Réponse du CEO en construction, aux bornes du CEO. */
export class CeoReplyBuilder extends StreamedReply {
  constructor() {
    super(MAX_CEO_REPLY_LENGTH, MAX_CEO_DELTA_LENGTH);
  }
}

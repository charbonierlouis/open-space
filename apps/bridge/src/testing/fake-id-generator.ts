import type { IdGenerator } from "../application/ports/id-generator";

/** Identifiants prévisibles : `req-1`, `req-2`… */
export class FakeIdGenerator implements IdGenerator {
  private count = 0;

  newRequestId(): string {
    this.count += 1;
    return `req-${this.count}`;
  }
}

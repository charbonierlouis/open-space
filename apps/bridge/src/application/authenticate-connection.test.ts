import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import { PairingDesk } from "../domain/connection/pairing-desk";
import type { DomainEvent } from "../domain/events";
import { FakeClock } from "../testing/fake-clock";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";
import { AuthenticateConnection, type ConnectionToAuthenticate } from "./authenticate-connection";
import type { PairingSecrets } from "./ports/pairing-secrets";
import type { RotatePairingCode } from "./rotate-pairing-code";

/** Version qu'aucun bridge de ce build ne parle encore : une app qui l'exige le trouve trop ancien. */
const TOO_NEW = PROTOCOL_VERSION + 1;

/** Secrets de test : les tokens sont égaux ou non, et on compte les comparaisons. */
class FakeSecrets implements PairingSecrets {
  comparisons = 0;
  generateToken(): string {
    return "generated";
  }
  generatePairingCode(): string {
    return "ABCDEF";
  }
  matches(expected: string, received: string): boolean {
    this.comparisons++;
    return expected === received;
  }
}

/** Connexion enregistrant l'ordre entre acceptation et événements rejoués. */
class RecordingConnection extends RecordingEventPublisher implements ConnectionToAuthenticate {
  readonly log: string[] = [];
  accepted: number[] = [];
  accept(protocolVersion: number): void {
    this.accepted.push(protocolVersion);
    this.log.push("accept");
  }
  deliverToken(token: string): void {
    this.log.push(`token:${token}`);
  }
  override publish(event: DomainEvent): void {
    this.log.push(event.kind);
    super.publish(event);
  }
}

function setup() {
  const h = createHarness();
  const secrets = new FakeSecrets();
  const desk = new PairingDesk();
  desk.issue("ABCDEF", 0);
  const clock = new FakeClock(1);
  const verdicts: string[] = [];
  const rotation: Pick<RotatePairingCode, "afterAttempt"> = {
    afterAttempt: (verdict) => verdicts.push(verdict),
  };
  const authenticate = new AuthenticateConnection(
    secrets,
    h.core.snapshotSessions,
    h.core.replayPendingPermissions,
    { desk, rotation, clock },
    h.core.usage,
  );
  return { h, secrets, authenticate, desk, verdicts };
}

const ACCEPTED = { kind: "accepted", protocolVersion: PROTOCOL_VERSION } as const;
const rejected = (reason: string) => ({ kind: "rejected", reason });

const hello = (token = "tok", protocolVersion: number = PROTOCOL_VERSION) =>
  ({ kind: "hello", protocolVersion, token }) as const;

describe("AuthenticateConnection", () => {
  it("accepte un app.hello valide : renvoie null, accepte la connexion puis envoie l'instantané", () => {
    const { authenticate } = setup();
    const connection = new RecordingConnection();
    expect(authenticate.execute(hello(), "tok", connection)).toEqual(ACCEPTED);
    expect(connection.log).toEqual(["accept", "SessionsSnapshot", "ClaudeUsageChanged"]);
  });

  it("rejoue l'utilisation de Claude après l'instantané : dernier état connu, « inconnu » sinon", () => {
    const { h, authenticate } = setup();
    const first = new RecordingConnection();
    authenticate.execute(hello(), "tok", first);
    expect(first.ofKind("ClaudeUsageChanged")[0]?.usage).toEqual({ status: "unknown" });
    h.core.usage.observe([{ limit: "five_hour", utilization: 0.5 }]);
    const second = new RecordingConnection();
    authenticate.execute(hello(), "tok", second);
    expect(second.ofKind("ClaudeUsageChanged")[0]?.usage).toMatchObject({
      status: "available",
      session: { percent: 50 },
    });
  });

  it("accepte avec la version négociée, transmise à la connexion", () => {
    const { authenticate } = setup();
    const connection = new RecordingConnection();
    const attempt = {
      kind: "hello",
      protocolVersion: MIN_PROTOCOL_VERSION,
      maxProtocolVersion: 99,
      token: "tok",
    } as const;
    expect(authenticate.execute(attempt, "tok", connection)).toEqual(ACCEPTED);
    expect(connection.accepted).toEqual([PROTOCOL_VERSION]);
    const old = new RecordingConnection();
    const withoutMax = {
      kind: "hello",
      protocolVersion: MIN_PROTOCOL_VERSION,
      token: "tok",
    } as const;
    expect(authenticate.execute(withoutMax, "tok", old)).toEqual({
      kind: "accepted",
      protocolVersion: MIN_PROTOCOL_VERSION,
    });
    expect(old.accepted).toEqual([MIN_PROTOCOL_VERSION]);
  });

  it("bridge trop ancien, max présent, token valide : maintenance, rien n'est accepté ni émis", () => {
    const { authenticate } = setup();
    const connection = new RecordingConnection();
    const attempt = {
      kind: "hello",
      protocolVersion: TOO_NEW,
      maxProtocolVersion: TOO_NEW + 1,
      token: "tok",
    } as const;
    expect(authenticate.execute(attempt, "tok", connection)).toEqual({
      kind: "mismatch",
      outdated: "bridge",
      maintenance: true,
    });
    expect(connection.log).toEqual([]);
  });

  it("bridge trop ancien, mauvais token : refus ordinaire sans maintenance", () => {
    const { authenticate } = setup();
    const attempt = {
      kind: "hello",
      protocolVersion: TOO_NEW,
      maxProtocolVersion: TOO_NEW + 1,
      token: "faux",
    } as const;
    expect(authenticate.execute(attempt, "tok", new RecordingConnection())).toEqual({
      kind: "mismatch",
      outdated: "bridge",
      maintenance: false,
    });
  });

  it("refuse tout autre message : invalid_message, sans comparer le token", () => {
    const { authenticate, secrets } = setup();
    const connection = new RecordingConnection();
    expect(authenticate.execute({ kind: "other" }, "tok", connection)).toEqual(
      rejected("invalid_message"),
    );
    expect(secrets.comparisons).toBe(0);
    expect(connection.log).toEqual([]);
  });

  it("refuse une autre version du protocole avant de comparer le token", () => {
    const { authenticate, secrets } = setup();
    const connection = new RecordingConnection();
    expect(authenticate.execute(hello("tok", PROTOCOL_VERSION + 1), "tok", connection)).toEqual({
      kind: "mismatch",
      outdated: "bridge",
      maintenance: false,
    });
    expect(secrets.comparisons).toBe(0);
    expect(connection.log).toEqual([]);
  });

  it("refuse un mauvais token : invalid_token, rien n'est rejoué", () => {
    const { h, authenticate } = setup();
    h.core.assignTask.execute(assignCommand());
    void h.launcher.launches[0]!.callbacks.askPermission(
      { tool: "Bash", input: {}, toolUseId: "u1" },
      h.launcher.launches[0]!.signal,
    );
    const connection = new RecordingConnection();
    expect(authenticate.execute(hello("faux"), "tok", connection)).toEqual(
      rejected("invalid_token"),
    );
    expect(connection.log).toEqual([]);
  });

  it("à la réussite, accepte puis rejoue les demandes en attente pour cette connexion seulement", () => {
    const { h, authenticate } = setup();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    void launch.callbacks.askPermission(
      { tool: "Bash", input: {}, toolUseId: "u1" },
      launch.signal,
    );
    const published = h.publisher.events.length;
    const connection = new RecordingConnection();

    expect(authenticate.execute(hello(), "tok", connection)).toEqual(ACCEPTED);

    expect(connection.log).toEqual([
      "accept",
      "SessionsSnapshot",
      "ClaudeUsageChanged",
      "AgentActivityChanged",
      "PermissionRequested",
    ]);
    expect(h.publisher.events).toHaveLength(published);
  });

  it("l'instantané reflète les sessions en cours, les fins récentes et la capacité, pour cette connexion seulement", async () => {
    const { h, authenticate } = setup();
    h.core.assignTask.execute(assignCommand({ taskId: "t0", attemptId: "old" }));
    h.launcher.launches[0]!.push({ kind: "failed", reason: "execution_error", message: "m" });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    h.core.assignTask.execute(assignCommand({ taskId: "t1", attemptId: "cur" }));
    const published = h.publisher.events.length;
    const connection = new RecordingConnection();

    expect(authenticate.execute(hello(), "tok", connection)).toEqual(ACCEPTED);

    expect(connection.ofKind("SessionsSnapshot")).toEqual([
      {
        kind: "SessionsSnapshot",
        capacity: 3,
        running: [{ taskId: "t1", agentId: "a1", attemptId: "cur", activity: "thinking" }],
        paused: [],
        finished: [expect.objectContaining({ kind: "TaskFailed", attemptId: "old" })],
      },
    ]);
    expect(h.publisher.events).toHaveLength(published);
  });

  it("refus : aucun instantané n'est émis avant l'authentification", () => {
    const { h, authenticate } = setup();
    h.core.assignTask.execute(assignCommand());
    for (const attempt of [
      { kind: "other" } as const,
      hello("faux"),
      hello("tok", PROTOCOL_VERSION + 1),
    ]) {
      const connection = new RecordingConnection();
      expect(authenticate.execute(attempt, "tok", connection)).not.toEqual(ACCEPTED);
      expect(connection.ofKind("SessionsSnapshot")).toEqual([]);
      expect(connection.log).toEqual([]);
    }
  });

  describe("app.pair", () => {
    const pair = (code = "ABCDEF", protocolVersion: number = PROTOCOL_VERSION) =>
      ({ kind: "pair", protocolVersion, code }) as const;

    it("succès : accept, puis le token (cette connexion seulement), puis l'instantané", () => {
      const { authenticate, verdicts } = setup();
      const connection = new RecordingConnection();
      expect(authenticate.execute(pair(), "tok", connection)).toEqual(ACCEPTED);
      expect(connection.log).toEqual([
        "accept",
        "token:tok",
        "SessionsSnapshot",
        "ClaudeUsageChanged",
      ]);
      expect(verdicts).toEqual(["paired"]);
    });

    it("succès : puis rejoue les permissions en attente, après l'instantané", () => {
      const { h, authenticate } = setup();
      h.core.assignTask.execute(assignCommand());
      const launch = h.launcher.launches[0]!;
      void launch.callbacks.askPermission(
        { tool: "Bash", input: {}, toolUseId: "u1" },
        launch.signal,
      );
      const published = h.publisher.events.length;
      const connection = new RecordingConnection();
      expect(authenticate.execute(pair(), "tok", connection)).toEqual(ACCEPTED);
      expect(connection.log).toEqual([
        "accept",
        "token:tok",
        "SessionsSnapshot",
        "ClaudeUsageChanged",
        "AgentActivityChanged",
        "PermissionRequested",
      ]);
      expect(h.publisher.events).toHaveLength(published);
    });

    it("le code est à usage unique", () => {
      const { authenticate } = setup();
      expect(authenticate.execute(pair(), "tok", new RecordingConnection())).toEqual(ACCEPTED);
      expect(authenticate.execute(pair(), "tok", new RecordingConnection())).toEqual(
        rejected("invalid_code"),
      );
    });

    it("mauvais code : invalid_code, ni token ni instantané", () => {
      const { authenticate, verdicts } = setup();
      const connection = new RecordingConnection();
      expect(authenticate.execute(pair("ZZZZZZ"), "tok", connection)).toEqual(
        rejected("invalid_code"),
      );
      expect(connection.log).toEqual([]);
      expect(verdicts).toEqual(["invalid_code"]);
    });

    it("autre version : protocol_mismatch, sans consommer d'essai ni prévenir la rotation", () => {
      const { authenticate, secrets, verdicts } = setup();
      const connection = new RecordingConnection();
      expect(authenticate.execute(pair("ABCDEF", PROTOCOL_VERSION + 1), "tok", connection)).toEqual(
        { kind: "mismatch", outdated: "bridge", maintenance: false },
      );
      expect(secrets.comparisons).toBe(0);
      expect(verdicts).toEqual([]);
    });

    it("5 échecs brûlent le code : le bon code reçoit too_many_attempts", () => {
      const { authenticate, verdicts } = setup();
      for (let i = 0; i < 5; i++) {
        expect(authenticate.execute(pair("ZZZZZZ"), "tok", new RecordingConnection())).toEqual(
          rejected("invalid_code"),
        );
      }
      const connection = new RecordingConnection();
      expect(authenticate.execute(pair(), "tok", connection)).toEqual(
        rejected("too_many_attempts"),
      );
      expect(connection.log).toEqual([]);
      expect(verdicts.at(-1)).toBe("too_many_attempts");
    });

    it("un message autre qu'app.pair ou app.hello ne consomme pas d'essai", () => {
      const { authenticate, verdicts } = setup();
      expect(authenticate.execute({ kind: "other" }, "tok", new RecordingConnection())).toEqual(
        rejected("invalid_message"),
      );
      expect(verdicts).toEqual([]);
    });
  });
});

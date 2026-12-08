import { describe, expect, it } from "vitest";
import {
  INITIAL_BRIDGE_STATE,
  type BridgeRejection,
  type BridgeState,
} from "../domain/connection-state";
import { MAX_TOKEN_BYTES } from "../domain/pairing";
import {
  ASSISTANT_COMMAND,
  COPY_MESSAGES,
  GUIDE_TEXT,
  GUIDE_FOOTER_ACTIONS,
  STEP_LABEL,
  canRelier,
  codeFieldMasked,
  isShortCodeInput,
  connectionStatus,
  copyToClipboard,
  guideFooterAction,
  guideFooterLabel,
  guideSteps,
  suggestsAdvancedSettings,
  shouldShowSafariHint,
  tokenTooLongMessage,
  type ConnectionStatusMessage,
} from "./connection-guide-view";

const state = (patch: Partial<BridgeState>): BridgeState => ({ ...INITIAL_BRIDGE_STATE, ...patch });

const REASONS: (BridgeRejection | null)[] = [
  "pairing_interrupted",
  "invalid_token",
  "protocol_mismatch",
  "handshake_timeout",
  "invalid_message",
  "invalid_code",
  "too_many_attempts",
  null,
];

/** Tous les états de connexion possibles du domaine (statut x raison de refus x token connu). */
function allStatuses(): ConnectionStatusMessage[] {
  const out: ConnectionStatusMessage[] = [];
  for (const hasToken of [true, false]) {
    for (const status of ["idle", "connecting", "connected", "disconnected"] as const) {
      for (const attempt of [0, 3]) {
        out.push(connectionStatus(state({ status, attempt }), { hasToken }));
      }
    }
    // Le domaine ne rend « rejected » que pour un refus fatal ; les autres raisons laissent « disconnected ».
    for (const rejection of REASONS) {
      const fatal =
        rejection === "invalid_token" ||
        rejection === "protocol_mismatch" ||
        rejection === "invalid_code" ||
        rejection === "pairing_interrupted" ||
        rejection === "too_many_attempts";
      const status = fatal ? "rejected" : "disconnected";
      out.push(connectionStatus(state({ status, rejection, attempt: 3 }), { hasToken }));
    }
  }
  return out;
}

describe("connectionStatus", () => {
  it("ordinateur introuvable : lancer l'assistant, nouvelle tentative automatique", () => {
    const s = connectionStatus(state({ status: "disconnected", attempt: 2 }), { hasToken: true });
    expect(s.text).toBe(
      "Ordinateur introuvable : lancez l'assistant (étape 1). Nouvelle tentative automatique…",
    );
    expect(s.tone).toBe("problem");
  });

  it("code refusé", () => {
    const s = connectionStatus(state({ status: "rejected", rejection: "invalid_token" }), {
      hasToken: true,
    });
    expect(s.text).toBe("Code refusé : recopiez le code affiché par l'assistant.");
    expect(s.tone).toBe("problem");
  });

  it("code refusé (code d'appairage) : recopier le dernier code affiché", () => {
    const s = connectionStatus(state({ status: "rejected", rejection: "invalid_code" }), {
      hasToken: false,
    });
    expect(s.text).toBe("Code refusé : recopiez le dernier code affiché par l'assistant.");
    expect(s.tone).toBe("problem");
  });

  it("liaison perdue pendant l'appairage : recopier le dernier code affiché", () => {
    const s = connectionStatus(state({ status: "rejected", rejection: "pairing_interrupted" }), {
      hasToken: false,
    });
    expect(s.text).toBe(
      "Liaison perdue pendant l'appairage : recopiez le dernier code affiché par l'assistant.",
    );
    expect(s.tone).toBe("problem");
  });

  it("trop d'essais : attendre le nouveau code", () => {
    const s = connectionStatus(state({ status: "rejected", rejection: "too_many_attempts" }), {
      hasToken: false,
    });
    expect(s.text).toBe(
      "Trop d'essais : attendez le nouveau code affiché par l'assistant, puis recopiez-le.",
    );
    expect(s.tone).toBe("problem");
  });

  it("refus de version sans côté connu : recharger la page ou mettre à jour l'assistant", () => {
    const s = connectionStatus(state({ status: "rejected", rejection: "protocol_mismatch" }), {
      hasToken: true,
    });
    expect(s.text).toBe(
      "Une mise à jour est nécessaire : rechargez la page, puis mettez à jour l'assistant si le problème persiste.",
    );
  });

  it("site trop ancien : recharger la page", () => {
    const s = connectionStatus(
      state({ status: "rejected", rejection: "protocol_mismatch", outdated: "app" }),
      { hasToken: true },
    );
    expect(s).toEqual({ text: "Cette page n'est plus à jour : rechargez-la.", tone: "problem" });
  });

  it("assistant trop ancien : une mise à jour de l'assistant est nécessaire", () => {
    const s = connectionStatus(state({ status: "update_required" }), { hasToken: true });
    expect(s).toEqual({
      text: "Une mise à jour de l'assistant est nécessaire.",
      tone: "problem",
    });
  });

  it("redémarrage après mise à jour : message en cours", () => {
    const s = connectionStatus(
      state({ status: "disconnected", update: { phase: "installing", requestId: "r" } }),
      { hasToken: true },
    );
    expect(s).toEqual({ text: "Redémarrage de l'assistant…", tone: "pending" });
  });

  it("refus sans raison connue : message générique, jamais le texte brut du protocole", () => {
    const unknown = connectionStatus(state({ status: "rejected", rejection: null }), {
      hasToken: true,
    });
    expect(unknown.text).toBe(
      "Connexion refusée par l'assistant : relancez-le (étape 1), puis réessayez.",
    );
    expect(unknown.tone).toBe("problem");
  });

  it("délai dépassé : l'assistant est joint, la reconnexion est automatique (pas « introuvable »)", () => {
    const s = connectionStatus(
      state({ status: "disconnected", rejection: "handshake_timeout", attempt: 1 }),
      { hasToken: true },
    );
    expect(s.text).toBe(
      "L'assistant n'a pas reçu le code à temps : nouvelle tentative automatique…",
    );
    expect(s.text).not.toContain("introuvable");
    expect(s.tone).toBe("problem");
  });

  it("demande incomprise : l'assistant est joint, la reconnexion est automatique", () => {
    const s = connectionStatus(
      state({ status: "disconnected", rejection: "invalid_message", attempt: 1 }),
      { hasToken: true },
    );
    expect(s.text).toBe("L'assistant n'a pas compris la demande : nouvelle tentative automatique…");
  });

  it("introuvable de façon répétée : renvoie vers les réglages avancés", () => {
    const early = connectionStatus(state({ status: "disconnected", attempt: 2 }), {
      hasToken: true,
    });
    const repeated = connectionStatus(state({ status: "disconnected", attempt: 3 }), {
      hasToken: true,
    });
    expect(early.text).not.toContain("Réglages avancés");
    expect(repeated.text).toBe(
      "Ordinateur introuvable : lancez l'assistant (étape 1). Nouvelle tentative automatique… Toujours introuvable ? Voir Réglages avancés.",
    );
  });

  it("connexion en cours", () => {
    expect(connectionStatus(state({ status: "connecting" }), { hasToken: true })).toEqual({
      text: "Connexion en cours…",
      tone: "pending",
    });
  });

  it("relié", () => {
    expect(connectionStatus(state({ status: "connected" }), { hasToken: true })).toEqual({
      text: "Relié",
      tone: "ok",
    });
  });

  it("au repos : invite à suivre les étapes, sans code ou avec code enregistré", () => {
    const fresh = connectionStatus(state({ status: "idle" }), { hasToken: false });
    const saved = connectionStatus(state({ status: "idle" }), { hasToken: true });
    expect(fresh.text).toBe("Pas encore relié : suivez les trois étapes.");
    expect(saved.text).toBe("Non relié : cliquez sur « Relier ».");
    expect(fresh.tone).toBe("neutral");
  });

  it("n'invente pas « trouvé, en attente du code » (le domaine ne distingue pas l'ouverture)", () => {
    for (const s of allStatuses()) expect(s.text).not.toContain("trouvé, en attente");
  });

  it("chaque message est non vide et sans mot technique", () => {
    // Seule exception, imposée par la relecture : « Liaison perdue pendant l'appairage : … ».
    const TECHNICAL = /\b(token|bridge|port|appairage|protocole)\b/i;
    const interrupted = /^Liaison perdue pendant l'appairage : recopiez/;
    for (const s of allStatuses()) {
      expect(s.text).not.toBe("");
      if (!interrupted.test(s.text)) expect(s.text).not.toMatch(TECHNICAL);
    }
  });
});

describe("guideSteps", () => {
  const steps = (patch: Partial<BridgeState>) => guideSteps(state(patch));

  it("au repos : étape 1 courante, les autres à venir", () => {
    expect(steps({ status: "idle" })).toEqual(["current", "upcoming", "upcoming"]);
  });

  it("ordinateur introuvable : retour à l'étape 1", () => {
    expect(steps({ status: "disconnected", attempt: 1 })).toEqual([
      "current",
      "upcoming",
      "upcoming",
    ]);
  });

  it("connexion en cours : le code est donné, étape 2 courante", () => {
    expect(steps({ status: "connecting", attempt: 0 })).toEqual(["done", "current", "upcoming"]);
  });

  it("nouvelle tentative après échec : étape 1 courante", () => {
    expect(steps({ status: "connecting", attempt: 2 })).toEqual([
      "current",
      "upcoming",
      "upcoming",
    ]);
  });

  it("code refusé : l'assistant a répondu, étape 2 courante", () => {
    expect(steps({ status: "rejected", rejection: "invalid_token" })).toEqual([
      "done",
      "current",
      "upcoming",
    ]);
  });

  it("versions différentes : étape 1 courante (mettre à jour l'assistant)", () => {
    expect(steps({ status: "rejected", rejection: "protocol_mismatch" })).toEqual([
      "current",
      "upcoming",
      "upcoming",
    ]);
  });

  it("mise à jour requise : étape 1 courante", () => {
    expect(steps({ status: "update_required" })).toEqual(["current", "upcoming", "upcoming"]);
  });

  it("relié : les trois étapes sont faites", () => {
    expect(steps({ status: "connected" })).toEqual(["done", "done", "done"]);
  });
});

describe("pied du guide", () => {
  it("« Relier » à l'arrêt ou après un refus ; l'arrêt est proposé dans tout état avec une connexion", () => {
    expect(guideFooterAction(state({ status: "idle" }))).toBe("connect");
    expect(guideFooterAction(state({ status: "rejected" }))).toBe("connect");
    expect(guideFooterAction(state({ status: "update_required" }))).toBe("connect");
    expect(guideFooterAction(state({ status: "update_required", maintenance: true }))).toBe(
      "disconnect",
    );
    expect(guideFooterAction(state({ status: "connecting" }))).toBe("disconnect");
    expect(guideFooterAction(state({ status: "disconnected", attempt: 2 }))).toBe("disconnect");
    expect(guideFooterAction(state({ status: "connected" }))).toBe("disconnect");
    expect(GUIDE_FOOTER_ACTIONS).toEqual({ connect: "Relier", disconnect: "Déconnecter" });
  });

  it("libellé de l'arrêt : « Arrêter d'essayer » pendant les tentatives, « Déconnecter » une fois relié", () => {
    expect(guideFooterLabel(state({ status: "idle" }))).toBe("Relier");
    expect(guideFooterLabel(state({ status: "rejected" }))).toBe("Relier");
    expect(guideFooterLabel(state({ status: "connecting" }))).toBe("Arrêter d'essayer");
    expect(guideFooterLabel(state({ status: "disconnected" }))).toBe("Arrêter d'essayer");
    expect(guideFooterLabel(state({ status: "connected" }))).toBe("Déconnecter");
  });

  it("« Relier » accepte le code court (en minuscules, avec tiret) comme le long code", () => {
    expect(canRelier("K7M-4QX")).toBe(true);
    expect(canRelier("k7m 4qx")).toBe(true);
  });

  it("le champ affiche la saisie en clair tant qu'elle peut être un code court, la masque au-delà", () => {
    expect(codeFieldMasked("K7M-4QX", false)).toBe(false);
    expect(codeFieldMasked("", false)).toBe(false);
    expect(codeFieldMasked("Ab0_-".repeat(9), false)).toBe(true);
    expect(codeFieldMasked("Ab0_-".repeat(9), true)).toBe(false);
  });

  it("masque une saisie courte qui ne peut pas être un code (caractère hors alphabet)", () => {
    expect(codeFieldMasked("ab_cd", false)).toBe(true);
    expect(codeFieldMasked("U7M-4QX", false)).toBe(true);
    expect(isShortCodeInput("ab_cd")).toBe(false);
  });

  it("laisse visible une saisie qui ressemble à un code en cours de frappe", () => {
    expect(codeFieldMasked("k7m 4q", false)).toBe(false);
    expect(codeFieldMasked("K7M-4QX", false)).toBe(false);
    expect(codeFieldMasked("o1l-i0", false)).toBe(false);
  });

  it("« Afficher / Masquer » n'est utile que pour une saisie qui n'est pas un code court", () => {
    expect(isShortCodeInput("K7M-4QX")).toBe(true);
    expect(isShortCodeInput("")).toBe(true);
    expect(isShortCodeInput("Ab0_-".repeat(9))).toBe(false);
  });

  it("le champ est toujours masqué une fois relié, même pour un code court", () => {
    expect(codeFieldMasked("K7M-4QX", false, { connected: true })).toBe(true);
  });

  it("« Relier » demande un code non vide et de taille raisonnable", () => {
    expect(canRelier("")).toBe(false);
    expect(canRelier("   ")).toBe(false);
    expect(canRelier("abc")).toBe(true);
    expect(canRelier("a".repeat(MAX_TOKEN_BYTES))).toBe(false);
  });

  it("le message de code trop long reste en langage simple", () => {
    expect(tokenTooLongMessage()).toBe(
      "Ce code est trop long : collez uniquement le code affiché par l'assistant.",
    );
  });
});

describe("copyToClipboard", () => {
  it("copié quand le presse-papiers accepte", async () => {
    let written = "";
    const outcome = await copyToClipboard("cmd", async (t) => {
      written = t;
    });
    expect(outcome).toBe("copied");
    expect(written).toBe("cmd");
  });

  it("repli manuel quand l'écriture échoue", async () => {
    expect(
      await copyToClipboard("cmd", async () => {
        throw new Error("refusé");
      }),
    ).toBe("manual");
  });

  it("repli manuel quand l'API est absente ou lève de façon synchrone", async () => {
    expect(await copyToClipboard("cmd", undefined)).toBe("manual");
    expect(
      await copyToClipboard("cmd", () => {
        throw new Error("sync");
      }),
    ).toBe("manual");
  });

  it("messages", () => {
    expect(COPY_MESSAGES).toEqual({
      copied: "Copié",
      manual: "Sélectionné : copiez avec Ctrl/Cmd+C",
    });
  });
});

describe("commande de l'assistant", () => {
  it("une seule constante : la commande du dépôt (le paquet n'est pas publié)", () => {
    expect(ASSISTANT_COMMAND).toBe("pnpm --filter open-space-bridge dev");
  });

  it("le texte du guide mentionne que `pnpm dev` lance tout ensemble", () => {
    expect(GUIDE_TEXT.commandTip).toContain("pnpm dev");
    expect(GUIDE_TEXT.commandTip).toContain("ensemble");
  });
});

describe("vocabulaire du guide", () => {
  it("aucun « token », « bridge », « port » ni « appairage » dans les textes affichés", () => {
    // La commande à copier (ASSISTANT_COMMAND) est du code, pas un libellé.
    for (const [key, text] of Object.entries(GUIDE_TEXT)) {
      expect(text, key).not.toMatch(/\b(token|bridge|port|appairage)\b/i);
    }
    for (const text of Object.values(COPY_MESSAGES)) {
      expect(text).not.toMatch(/\b(token|bridge|port|appairage)\b/i);
    }
    for (const text of Object.values(GUIDE_FOOTER_ACTIONS)) {
      expect(text).not.toMatch(/\b(token|bridge|port|appairage)\b/i);
    }
    for (const text of Object.values(STEP_LABEL)) {
      expect(text).not.toMatch(/\b(token|bridge|port|appairage)\b/i);
    }
    expect(tokenTooLongMessage()).not.toMatch(/\b(token|bridge|port|appairage)\b/i);
  });

  it("le libellé du champ demande de recopier le code court, avec un exemple", () => {
    expect(GUIDE_TEXT.codeLabel).toBe("Recopiez le code affiché par l'assistant (ex. K7M-4QX)");
  });

  it("rassure : les fichiers restent sur l'ordinateur", () => {
    expect(GUIDE_TEXT.reassurance).toBe(
      "Vos fichiers ne quittent jamais votre machine : Open Space ne fait qu'afficher ce que font vos agents.",
    );
  });
});

describe("shouldShowSafariHint", () => {
  const failing = state({ status: "disconnected", attempt: 1 });

  it("vrai sous Safari, en https, après une tentative échouée", () => {
    expect(shouldShowSafariHint(failing, true, "https:")).toBe(true);
    expect(shouldShowSafariHint(state({ status: "connecting", attempt: 2 }), true, "https:")).toBe(
      true,
    );
  });

  it("faux hors Safari, hors https, sans tentative ou si le statut n'est pas en échec", () => {
    expect(shouldShowSafariHint(failing, false, "https:")).toBe(false);
    expect(shouldShowSafariHint(failing, true, "http:")).toBe(false);
    expect(shouldShowSafariHint({ ...failing, attempt: 0 }, true, "https:")).toBe(false);
    expect(shouldShowSafariHint(state({ status: "connected", attempt: 1 }), true, "https:")).toBe(
      false,
    );
  });
});

describe("renvoi vers les réglages avancés", () => {
  it.each(REASONS)("raison %s : renvoi dès la 3e tentative, pas avant", (rejection) => {
    const early = connectionStatus(state({ status: "disconnected", attempt: 2, rejection }), {
      hasToken: true,
    });
    const repeated = connectionStatus(state({ status: "disconnected", attempt: 3, rejection }), {
      hasToken: true,
    });
    expect(early.text).not.toContain("Réglages avancés");
    expect(repeated.text).toContain("Toujours introuvable ? Voir Réglages avancés.");
    expect(suggestsAdvancedSettings(state({ status: "disconnected", attempt: 2, rejection }))).toBe(
      false,
    );
    expect(suggestsAdvancedSettings(state({ status: "disconnected", attempt: 3, rejection }))).toBe(
      true,
    );
  });

  it("jamais hors reconnexion (connecté, refusé, inactif, en cours)", () => {
    for (const status of ["idle", "connecting", "connected", "rejected"] as const) {
      expect(suggestsAdvancedSettings(state({ status, attempt: 5 }))).toBe(false);
    }
  });
});

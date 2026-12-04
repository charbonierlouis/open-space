import { describe, expect, it } from "vitest";
import {
  classifyBrowserAction,
  sensitiveHandling,
  type BrowserActionRequest,
} from "./classify-browser-action";
import type { ElementFacts } from "./element-facts";

const facts = (over: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: "div",
  inForm: false,
  download: false,
  ...over,
});
const click = (over: Partial<ElementFacts> = {}): BrowserActionRequest => ({
  kind: "click",
  element: facts(over),
});
const type = (over: Partial<ElementFacts> = {}, submit = false): BrowserActionRequest => ({
  kind: "type",
  element: facts({ tag: "input", type: "text", ...over }),
  submit,
});
const open = {};

describe("classifyBrowserAction : actions ordinaires", () => {
  it("laisse passer snapshot et screenshot", () => {
    expect(classifyBrowserAction({ kind: "snapshot" }, open)).toBeUndefined();
    expect(classifyBrowserAction({ kind: "screenshot" }, open)).toBeUndefined();
  });

  it("laisse passer un clic sur un bouton ordinaire et un lien http(s)", () => {
    expect(
      classifyBrowserAction(click({ tag: "button", type: "button", name: "Menu" }), open),
    ).toBe(undefined);
    expect(
      classifyBrowserAction(
        click({ tag: "a", href: "https://example.com/a", name: "Accueil" }),
        open,
      ),
    ).toBeUndefined();
  });

  it("laisse passer la saisie dans un champ de texte", () => {
    expect(classifyBrowserAction(type({ type: "text", inForm: true }), open)).toBeUndefined();
    expect(
      classifyBrowserAction(type({ tag: "textarea", type: "textarea" }), open),
    ).toBeUndefined();
  });

  it("laisse passer Entrée (submit) hors formulaire", () => {
    expect(classifyBrowserAction(type({ inForm: false }, true), open)).toBeUndefined();
  });
});

describe("classifyBrowserAction : réseau local", () => {
  it("demande l'accord pour une adresse locale, même sans liste", () => {
    for (const url of [
      "http://localhost:3000/",
      "http://127.0.0.1/",
      "http://192.168.1.1/",
      "http://[::1]/",
      "http://169.254.169.254/latest",
    ]) {
      expect(classifyBrowserAction({ kind: "navigate", url }, open), url).toBe(
        "domain_not_allowed",
      );
    }
  });

  it("une entrée explicite de la liste l'autorise", () => {
    expect(
      classifyBrowserAction(
        { kind: "navigate", url: "http://127.0.0.1:8080/" },
        { allowedDomains: ["127.0.0.1"] },
      ),
    ).toBeUndefined();
  });

  it("un lien vers le réseau local demande aussi l'accord", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "a", href: "http://10.0.0.2/admin", name: "Admin" }),
        open,
      ),
    ).toBe("domain_not_allowed");
  });
});

describe("classifyBrowserAction : navigation", () => {
  const navigate = (url: string): BrowserActionRequest => ({ kind: "navigate", url });

  it("laisse passer une URL http(s), sans liste de domaines", () => {
    expect(classifyBrowserAction(navigate("https://example.com/x"), open)).toBeUndefined();
    expect(classifyBrowserAction(navigate("http://93.184.216.34:3000/"), open)).toBeUndefined();
  });

  it.each([
    "file:///etc/passwd",
    "chrome://settings",
    "javascript:alert(1)",
    "data:text/html,x",
    "about:blank",
    "ftp://example.com/",
    "pas une url",
    "/relatif",
  ])("refuse %s (blocked_url)", (url) => {
    expect(classifyBrowserAction(navigate(url), open)).toBe("blocked_url");
  });

  it("demande l'accord hors de la liste de domaines", () => {
    const policy = { allowedDomains: ["example.com"] };
    expect(classifyBrowserAction(navigate("https://shop.example.com/"), policy)).toBeUndefined();
    expect(classifyBrowserAction(navigate("https://autre.test/"), policy)).toBe(
      "domain_not_allowed",
    );
  });

  it("demande l'accord pour tout domaine avec une liste vide", () => {
    expect(classifyBrowserAction(navigate("https://example.com/"), { allowedDomains: [] })).toBe(
      "domain_not_allowed",
    );
  });

  it("le schéma interdit l'emporte sur la liste de domaines", () => {
    expect(classifyBrowserAction(navigate("file:///x"), { allowedDomains: [] })).toBe(
      "blocked_url",
    );
  });
});

describe("classifyBrowserAction : refus (prise de main)", () => {
  it("refuse la saisie dans un champ de mot de passe", () => {
    expect(classifyBrowserAction(type({ type: "password" }), open)).toBe("password_field");
  });

  it("reconnaît un mot de passe par autocomplete, même sous un autre type", () => {
    expect(
      classifyBrowserAction(type({ type: "text", autocomplete: "current-password" }), open),
    ).toBe("password_field");
    expect(classifyBrowserAction(type({ type: "text", autocomplete: "new-password" }), open)).toBe(
      "password_field",
    );
    expect(
      classifyBrowserAction(
        type({ type: "text", autocomplete: "section-a billing new-password" }),
        open,
      ),
    ).toBe("password_field");
  });

  it("reconnaît un mot de passe par name, id, placeholder ou nom accessible", () => {
    for (const over of [
      { htmlName: "user_pwd" },
      { htmlName: "Passwd" },
      { id: "login-password" },
      { placeholder: "Votre mot de passe" },
      { placeholder: "PIN" },
      { name: "Code secret (passcode)" },
      { name: "Mot de passe" },
    ]) {
      expect(classifyBrowserAction(type(over), open), JSON.stringify(over)).toBe("password_field");
    }
  });

  it("ne prend pas un mot ordinaire pour un mot de passe", () => {
    for (const over of [
      { htmlName: "nom" },
      { placeholder: "Votre pinceau" },
      { name: "Adresse e-mail" },
    ]) {
      expect(classifyBrowserAction(type(over), open), JSON.stringify(over)).toBeUndefined();
    }
  });

  it("le mot de passe l'emporte même avec submit", () => {
    expect(classifyBrowserAction(type({ type: "password", inForm: true }, true), open)).toBe(
      "password_field",
    );
  });

  it("refuse un champ de fichier (clic ou saisie)", () => {
    expect(classifyBrowserAction(click({ tag: "input", type: "file" }), open)).toBe("file_upload");
    expect(classifyBrowserAction(type({ tag: "input", type: "file" }), open)).toBe("file_upload");
  });

  it.each(["javascript:alert(1)", "file:///etc/hosts", "data:text/html,x", "mailto:a@b.c"])(
    "refuse un lien vers %s (blocked_url)",
    (href) => {
      expect(classifyBrowserAction(click({ tag: "a", href, name: "x" }), open)).toBe("blocked_url");
    },
  );

  it("le refus l'emporte sur une demande d'accord", () => {
    expect(
      classifyBrowserAction(click({ tag: "a", href: "javascript:x", download: true }), open),
    ).toBe("blocked_url");
  });
});

describe("classifyBrowserAction : demandes d'accord", () => {
  it("demande pour un lien de téléchargement", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "a", href: "https://example.com/f.zip", download: true }),
        open,
      ),
    ).toBe("download");
  });

  it("demande pour un envoi de formulaire par un bouton submit", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "button", type: "submit", inForm: true, name: "Envoyer" }),
        open,
      ),
    ).toBe("form_submit");
    expect(
      classifyBrowserAction(
        click({ tag: "input", type: "submit", inForm: true, name: "Go" }),
        open,
      ),
    ).toBe("form_submit");
    expect(classifyBrowserAction(click({ tag: "input", type: "image", inForm: true }), open)).toBe(
      "form_submit",
    );
  });

  it("ne demande pas pour un bouton de formulaire qui n'envoie pas", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "button", type: "button", inForm: true, name: "Aperçu" }),
        open,
      ),
    ).toBeUndefined();
    expect(
      classifyBrowserAction(click({ tag: "button", type: "reset", inForm: true }), open),
    ).toBeUndefined();
  });

  it("ne demande pas pour un bouton submit hors de tout formulaire", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "button", type: "submit", inForm: false, name: "Ok" }),
        open,
      ),
    ).toBeUndefined();
  });

  it("demande pour Entrée (submit) dans un champ de formulaire", () => {
    expect(classifyBrowserAction(type({ inForm: true }, true), open)).toBe("form_submit");
  });

  it.each([
    "Acheter maintenant",
    "Payer 25 €",
    "Passer la commande",
    "Valider le paiement",
    "Buy now",
    "Place order",
    "Checkout",
    "Complete purchase",
  ])("demande pour un bouton de paiement « %s » (purchase)", (name) => {
    expect(classifyBrowserAction(click({ tag: "button", type: "button", name }), open)).toBe(
      "purchase",
    );
  });

  it("purchase l'emporte sur form_submit", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "button", type: "submit", inForm: true, name: "Payer" }),
        open,
      ),
    ).toBe("purchase");
  });

  it("reconnaît un paiement sur un lien ou un rôle bouton", () => {
    expect(
      classifyBrowserAction(
        click({ tag: "a", href: "https://shop.test/pay", name: "Payer" }),
        open,
      ),
    ).toBe("purchase");
    expect(classifyBrowserAction(click({ tag: "div", role: "button", name: "Buy" }), open)).toBe(
      "purchase",
    );
  });

  it("ne confond pas un mot qui contient la racine (« payload », « border »)", () => {
    expect(
      classifyBrowserAction(click({ tag: "button", type: "button", name: "Payload" }), open),
    ).toBeUndefined();
    expect(
      classifyBrowserAction(click({ tag: "button", type: "button", name: "Border" }), open),
    ).toBeUndefined();
  });

  it("demande pour un lien vers un domaine hors liste", () => {
    const policy = { allowedDomains: ["example.com"] };
    expect(
      classifyBrowserAction(click({ tag: "a", href: "https://autre.test/x", name: "Là" }), policy),
    ).toBe("domain_not_allowed");
    expect(
      classifyBrowserAction(
        click({ tag: "a", href: "https://www.example.com/x", name: "Là" }),
        policy,
      ),
    ).toBeUndefined();
  });

  it("un lien sans href ne dépend pas de la liste", () => {
    expect(
      classifyBrowserAction(click({ tag: "a", name: "Ancre" }), { allowedDomains: [] }),
    ).toBeUndefined();
  });
});

describe("sensitiveHandling", () => {
  it("demande l'accord pour form_submit, purchase, download, domain_not_allowed", () => {
    for (const reason of ["form_submit", "purchase", "download", "domain_not_allowed"] as const) {
      expect(sensitiveHandling(reason)).toBe("ask");
    }
  });

  it("refuse password_field, blocked_url, file_upload", () => {
    for (const reason of ["password_field", "blocked_url", "file_upload"] as const) {
      expect(sensitiveHandling(reason)).toBe("refuse");
    }
  });
});

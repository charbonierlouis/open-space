// Page d'accord local (#156). Tout le texte de la demande est inséré avec `textContent` (jamais interprété comme
// du HTML). Les saisies masquées ne vont qu'au processus principal (`submit`), puis les champs
// sont vidés ; rien n'est écrit dans les journaux. « Refuser » est le bouton par défaut ; Échap est
// aussi géré par le processus principal.
/* global document, window */
const api = window.openSpaceConsent;
const $ = (id) => document.getElementById(id);

function addVariableRow() {
  const row = document.createElement("div");
  row.className = "row";
  const name = document.createElement("input");
  name.type = "text";
  name.placeholder = "NOM_DE_LA_VARIABLE";
  name.autocomplete = "off";
  name.spellcheck = false;
  const value = document.createElement("input");
  value.type = "password";
  value.placeholder = "valeur (masquée)";
  value.autocomplete = "off";
  value.spellcheck = false;
  row.append(name, value);
  $("variables").append(row);
}

async function main() {
  const request = await api.load();
  if (!request) return;
  $("title").textContent = request.title;
  $("lines").textContent = request.lines.join("\n");
  for (const warning of request.warnings) {
    const item = document.createElement("li");
    item.textContent = `Avertissement : ${warning}`;
    $("warnings").append(item);
  }

  if (request.question) {
    $("question").textContent = request.question;
  }

  let rows = 0;
  if (request.collects === "access_key") {
    $("access-key").hidden = false;
    if (request.storedCredential) {
      $("key-label").textContent =
        "Clé d'accès (saisie masquée, vide : garder la clé rangée, - : la supprimer)";
    }
  }
  if (request.collects === "oauth_client") {
    $("oauth-client").hidden = false;
  }
  if (request.collects === "environment") {
    $("environment").hidden = false;
    if (request.storedCredential) {
      $("environment-label").textContent =
        "Variables d'environnement secrètes (valeurs masquées, vides : garder la clé rangée, nom « - » seul : la supprimer).";
    }
    addVariableRow();
    rows = 1;
    $("add").addEventListener("click", () => {
      if (rows >= request.maxVariables) return;
      addVariableRow();
      rows += 1;
      if (rows >= request.maxVariables) $("add").disabled = true;
    });
  }

  // Clics anticipés : « Autoriser » est inopérant juste après l'affichage et à chaque retour du focus
  // (le processus principal applique le même délai, c'est lui qui fait foi).
  const GUARD_MS = 700;
  let guardTimer;
  const guard = () => {
    $("allow").disabled = true;
    clearTimeout(guardTimer);
    guardTimer = setTimeout(() => {
      $("allow").disabled = false;
    }, GUARD_MS);
  };
  guard();
  window.addEventListener("focus", guard);

  const clear = () => {
    for (const input of document.querySelectorAll("input")) input.value = "";
  };
  let busy = false;
  $("refuse").addEventListener("click", () => {
    clear();
    api.cancel();
  });
  $("allow").addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    $("error").textContent = "";
    let input = {};
    if (request.collects === "access_key") {
      input = { header: $("header").value, key: $("key").value };
    } else if (request.collects === "oauth_client") {
      input = { clientId: $("client-id").value, clientSecret: $("client-secret").value };
    } else if (request.collects === "environment") {
      input = {
        variables: [...$("variables").children].map((row) => [
          row.children[0].value,
          row.children[1].value,
        ]),
      };
    }
    const reply = await api.submit(input);
    if (!reply.ok) {
      // Le message vient du processus principal et ne reprend jamais la saisie.
      $("error").textContent = reply.message ?? "Saisie invalide.";
      for (const input of document.querySelectorAll("input[type=password]")) input.value = "";
    } else {
      clear();
    }
    busy = false;
  });
  $("refuse").focus();
}

main();

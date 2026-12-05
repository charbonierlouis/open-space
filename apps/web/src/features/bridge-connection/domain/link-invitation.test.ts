import { describe, expect, it } from "vitest";
import { parseLinkInvitation } from "./link-invitation";

describe("parseLinkInvitation : l'invitation à relier lue dans le fragment de l'URL", () => {
  it("lit le code et le port d'un fragment bien formé", () => {
    expect(parseLinkInvitation("#code=K7M4QX&port=4317")).toEqual({ code: "K7M4QX", port: 4317 });
  });

  it("accepte les paramètres dans l'autre ordre", () => {
    expect(parseLinkInvitation("#port=4400&code=K7M4QX")).toEqual({ code: "K7M4QX", port: 4400 });
  });

  it.each([1, 65535])("accepte les ports limites (%i)", (port) => {
    expect(parseLinkInvitation(`#code=K7M4QX&port=${port}`)?.port).toBe(port);
  });

  it.each([
    ["fragment vide", ""],
    ["dièse seul", "#"],
    ["code manquant", "#port=4317"],
    ["port manquant", "#code=K7M4QX"],
    ["code en double", "#code=K7M4QX&code=K7M4QX&port=4317"],
    ["port en double", "#code=K7M4QX&port=4317&port=4317"],
    ["paramètre en trop", "#code=K7M4QX&port=4317&x=1"],
    ["paramètre vide", "#code=K7M4QX&port=4317&"],
    ["code en minuscules (pas de normalisation)", "#code=k7m4qx&port=4317"],
    ["code avec confusion de lecture (O)", "#code=K7M4QO&port=4317"],
    ["code trop court", "#code=K7M4Q&port=4317"],
    ["code trop long", "#code=K7M4QXX&port=4317"],
    ["code avec espace encodé", "#code=K7M4Q%20&port=4317"],
    ["port zéro", "#code=K7M4QX&port=0"],
    ["port trop grand", "#code=K7M4QX&port=65536"],
    ["port non entier", "#code=K7M4QX&port=43.17"],
    ["port avec zéro initial", "#code=K7M4QX&port=04317"],
    ["port signé", "#code=K7M4QX&port=%2B4317"],
    ["port non numérique", "#code=K7M4QX&port=abc"],
    ["port vide", "#code=K7M4QX&port="],
    ["clé inconnue à la place du port", "#code=K7M4QX&prot=4317"],
    ["sans dièse initial", "code=K7M4QX&port=4317"],
  ])("rejette : %s", (_name, hash) => {
    expect(parseLinkInvitation(hash)).toBeNull();
  });
});

import type { DeliverableFile } from "../application/read-deliverable";

/** Nom du fichier téléchargé : le dernier segment du chemin, sans caractère de contrôle ni guillemet. */
export function downloadName(path: string): string {
  const last = path.slice(path.lastIndexOf("/") + 1);
  const name = Array.from(last, (char) => {
    const code = char.charCodeAt(0);
    return code < 0x20 || code === 0x7f || char === '"' || char === "\\" ? "_" : char;
  }).join("");
  return name === "" ? "livrable" : name;
}

/** Options du Blob téléchargé : le type MIME de la table, jamais `application/octet-stream`. */
export function downloadBlobOptions(file: { readonly mime: string }): BlobPropertyBag {
  return { type: file.mime };
}

/**
 * Enregistre le contenu sur l'ordinateur de l'utilisateur : un Blob (type MIME de la table, jamais
 * du contenu) et un lien `download` éphémère. Rien n'est ouvert dans l'application.
 */
export function saveDeliverable(path: string, file: DeliverableFile): void {
  const url = URL.createObjectURL(new Blob([file.data as BlobPart], downloadBlobOptions(file)));
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName(path);
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

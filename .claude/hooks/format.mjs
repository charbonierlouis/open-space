#!/usr/bin/env node
// Hook PostToolUse : formate avec Prettier le fichier que Claude vient d'écrire ou de modifier.
import { execFileSync } from "node:child_process";

let input = "";
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  try {
    const filePath = JSON.parse(input)?.tool_input?.file_path;
    if (!filePath) return;
    execFileSync("pnpm", ["exec", "prettier", "--write", "--ignore-unknown", filePath], {
      stdio: "ignore",
      // Sous Windows, pnpm est un script .cmd qui ne se lance qu'à travers un shell.
      shell: process.platform === "win32",
    });
  } catch {
    // Le formatage ne doit jamais bloquer Claude : /verify rattrapera les écarts.
  }
});

import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import { STDIO_PROGRAM_PATTERN } from "@open-space/shared/domain";
import type { ProgramResolver } from "../../application/ports/program-resolver";

/**
 * Résolution dans le `PATH` capturé au démarrage du bridge. Seules les entrées ABSOLUES comptent :
 * une entrée vide, `.` ou relative désignerait le dossier courant (donc le projet de la tâche), où
 * un dépôt hostile pourrait déposer un faux `npx`. Le chemin renvoyé est celui trouvé (liens non
 * suivis : le nom du programme compte pour certains exécutables).
 */
export class PathProgramResolver implements ProgramResolver {
  constructor(private readonly pathValue: string = process.env.PATH ?? "") {}

  resolve(program: string): string | null {
    // Nom nu seulement : ni séparateur, ni option, ni espace (jamais un chemin glissé dans le nom).
    if (!STDIO_PROGRAM_PATTERN.test(program)) return null;
    for (const directory of this.pathValue.split(path.delimiter)) {
      if (!path.isAbsolute(directory)) continue;
      const candidate = path.join(directory, program);
      if (isExecutableFile(candidate)) return candidate;
    }
    return null;
  }

  isExecutableFile(absolutePath: string): boolean {
    return path.isAbsolute(absolutePath) && isExecutableFile(absolutePath);
  }
}

function isExecutableFile(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

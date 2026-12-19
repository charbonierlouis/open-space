// Point d'entrée « connexion à Claude » pour la coque de bureau (#218) : commandes qui ouvrent
// `claude /login` dans un terminal du système et lanceur détaché, SANS la racine de composition
// (ni le SDK, ni `ws`). La coque les réutilise : la logique de lancement n'est pas dupliquée.
export {
  BINARY_ENV_VAR,
  buildLoginCommands,
  type LoginCommand,
  spawnDetached,
} from "./infrastructure/system/terminal-claude-login";

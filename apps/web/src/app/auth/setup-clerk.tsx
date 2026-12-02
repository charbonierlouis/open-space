/** Page « Configurez Clerk » : montrée quand l'application n'a ni clés Clerk ni utilisateur de développement. */
export function SetupClerk({ missing }: { missing: readonly string[] }) {
  return (
    <section
      aria-labelledby="setup-clerk-title"
      className="flex flex-col gap-4 rounded-3xl bg-white p-8 text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)]"
    >
      <h2 id="setup-clerk-title" className="text-2xl font-bold">
        Configurez Clerk
      </h2>
      <p className="text-sm text-[#3F3E4A]">
        Open Space protège vos données par un compte. Aucune clé Clerk n&apos;est configurée : rien
        ne s&apos;affiche tant que la connexion n&apos;est pas en place.
      </p>
      {missing.length > 0 && (
        <div>
          <p className="text-sm font-bold">Variables manquantes</p>
          <ul className="mt-1 flex flex-col gap-1">
            {missing.map((name) => (
              <li key={name}>
                <code className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs">{name}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-[#3F3E4A]">
        <li>Créez une application Clerk (gratuite) sur clerk.com.</li>
        <li>
          Copiez ses deux clés dans <code className="font-mono text-xs">apps/web/.env.local</code>.
        </li>
        <li>Relancez le serveur.</li>
      </ol>
      <p className="text-sm text-[#3F3E4A]">
        En développement local, sans compte Clerk, vous pouvez définir{" "}
        <code className="font-mono text-xs">OPEN_SPACE_DEV_USER_ID=dev</code> (jamais en
        production). Ce mode ne récupère pas les données existantes. Ne pointez jamais{" "}
        <code className="font-mono text-xs">DATABASE_URL</code> vers la base de production en local.
      </p>
    </section>
  );
}

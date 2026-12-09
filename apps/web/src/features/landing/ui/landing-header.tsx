import Link from "next/link";
import { BuildingIcon } from "@/shared/ui/icons";
import { NAV_ACTIONS, NAV_LINKS, SECTION_IDS, SIGN_IN_HREF, SIGN_UP_HREF } from "./landing-content";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4]";

/**
 * Liens d'évitement (visibles au clavier uniquement) et barre de navigation. Le menu mobile est
 * un `<details>` : il s'ouvre et se ferme au clavier sans aucun JavaScript.
 */
export function LandingHeader() {
  return (
    <>
      <a
        href={`#${SECTION_IDS.content}`}
        className={`sr-only z-50 rounded-lg bg-white px-4 py-2 font-bold text-[#1C1B22] focus:not-sr-only focus:absolute focus:top-3 focus:left-3 ${focus}`}
      >
        {NAV_ACTIONS.skipToContent}
      </a>
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#2E2A45]/95 text-white backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <Link href="/bienvenue" className={`flex items-center gap-3 text-lg font-bold ${focus}`}>
            <span className="flex size-9 items-center justify-center rounded-xl bg-[#4F46E5]">
              <BuildingIcon className="size-5" />
            </span>
            Open Space
          </Link>

          <nav aria-label="Navigation principale" className="hidden items-center gap-6 md:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className={`text-sm font-semibold text-white/90 hover:text-white hover:underline ${focus}`}
              >
                {link.label}
              </a>
            ))}
            <a
              href={SIGN_IN_HREF}
              className={`text-sm font-semibold text-white/90 hover:text-white hover:underline ${focus}`}
            >
              {NAV_ACTIONS.signIn}
            </a>
            <a
              href={SIGN_UP_HREF}
              className={`rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] ${focus}`}
            >
              {NAV_ACTIONS.signUp}
            </a>
          </nav>

          <details className="group relative md:hidden">
            <summary
              className={`flex cursor-pointer list-none items-center rounded-xl border border-white/30 px-4 py-2 text-sm font-bold marker:hidden [&::-webkit-details-marker]:hidden ${focus}`}
            >
              {NAV_ACTIONS.menu}
            </summary>
            <nav
              aria-label="Navigation principale (mobile)"
              className="absolute top-full right-0 mt-2 flex w-64 flex-col gap-1 rounded-2xl bg-white p-3 text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)]"
            >
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="rounded-lg px-3 py-2 font-semibold hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-[#4F46E5]"
                >
                  {link.label}
                </a>
              ))}
              <a
                href={SIGN_IN_HREF}
                className="rounded-lg px-3 py-2 font-semibold hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-[#4F46E5]"
              >
                {NAV_ACTIONS.signIn}
              </a>
              <a
                href={SIGN_UP_HREF}
                className="rounded-xl bg-[#4F46E5] px-3 py-2 text-center font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
              >
                {NAV_ACTIONS.signUp}
              </a>
            </nav>
          </details>
        </div>
      </header>
    </>
  );
}

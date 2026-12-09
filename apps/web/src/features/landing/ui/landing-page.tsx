import type { ReactNode } from "react";
import {
  BuildingIcon,
  ClipboardIcon,
  DeskIcon,
  HandIcon,
  ShopIcon,
  TeamIcon,
  WorkflowIcon,
} from "@/shared/ui/icons";
import { FloorIllustration } from "./floor-illustration";
import {
  FAQ,
  FAQ_SECTION,
  FEATURES,
  FEATURES_SECTION,
  FINAL_CTA,
  FOOTER,
  FOOTER_LINKS,
  HERO,
  NAV_ACTIONS,
  SECTION_IDS,
  STEPS,
  STEPS_SECTION,
  TRUST_POINTS,
  TRUST_SECTION,
} from "./landing-content";
import { LandingHeader } from "./landing-header";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]";
const primaryButton = `inline-flex items-center justify-center rounded-xl bg-[#4F46E5] px-6 py-3 text-base font-bold text-white hover:bg-[#4338CA] max-sm:w-full ${focus}`;

/** Une des icônes existantes de l'application par fonctionnalité, dans l'ordre de `FEATURES`. */
const FEATURE_ICONS: readonly ReactNode[] = [
  <ShopIcon key="shop" className="size-6" />,
  <WorkflowIcon key="workflow" className="size-6" />,
  <HandIcon key="hand" className="size-6" />,
  <DeskIcon key="desk" className="size-6" />,
  <ClipboardIcon key="clipboard" className="size-6" />,
  <BuildingIcon key="building" className="size-6" />,
];

function SectionHeading({ id, title, intro }: { id: string; title: string; intro?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <h2 id={id} className="text-3xl font-bold text-balance">
        {title}
      </h2>
      {intro ? <p className="mt-3 text-lg text-[#3F3E4A]">{intro}</p> : null}
    </div>
  );
}

function Hero({ signUpHref }: { signUpHref: string }) {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate overflow-hidden bg-[#2E2A45] px-4 pt-12 pb-16 text-white sm:px-8 lg:pt-20 lg:pb-24"
    >
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <div className="absolute -top-24 -left-24 size-96 rounded-full bg-[#4F46E5] opacity-60 blur-3xl" />
        <div className="absolute right-0 bottom-0 size-[28rem] rounded-full bg-[#0F766E] opacity-40 blur-3xl" />
      </div>
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
        <div className="flex flex-col gap-6 max-lg:items-center max-lg:text-center">
          <p className="inline-flex w-fit items-center rounded-full border border-white/30 px-3 py-1 text-sm font-semibold text-white">
            {HERO.badge}
          </p>
          <h1 id="hero-title" className="text-4xl leading-tight font-bold text-balance lg:text-6xl">
            {HERO.title}
          </h1>
          <p className="max-w-xl text-lg text-white/90">{HERO.subtitle}</p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <a href={signUpHref} className={`${primaryButton} focus-visible:outline-[#5EEAD4]`}>
              {HERO.primaryCta}
            </a>
            <a
              href={HERO.secondaryHref}
              className="inline-flex items-center justify-center rounded-xl border border-white/40 px-6 py-3 text-base font-bold text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4] max-sm:w-full"
            >
              {HERO.secondaryCta}
            </a>
          </div>
        </div>
        <figure className="mx-auto w-full max-w-xl">
          <FloorIllustration className="h-auto w-full" />
          <figcaption className="sr-only">{HERO.illustrationCaption}</figcaption>
        </figure>
      </div>
    </section>
  );
}

function Steps({ signUpHref }: { signUpHref: string }) {
  return (
    <section
      id={SECTION_IDS.steps}
      aria-labelledby="steps-title"
      className="scroll-mt-16 bg-white px-4 py-16 sm:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-6xl">
        <SectionHeading id="steps-title" title={STEPS_SECTION.title} intro={STEPS_SECTION.intro} />
        <ol className="mt-12 grid gap-8 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-3 rounded-3xl bg-[#F4F3FA] p-6">
              <span
                aria-hidden="true"
                className="flex size-10 items-center justify-center rounded-full bg-[#4F46E5] text-lg font-bold text-white"
              >
                {index + 1}
              </span>
              <h3 className="text-xl font-bold">{step.title}</h3>
              <p className="text-[#3F3E4A]">{step.text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-10 flex justify-center">
          <a href={signUpHref} className={primaryButton}>
            {HERO.primaryCta}
          </a>
        </p>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section
      id={SECTION_IDS.features}
      aria-labelledby="features-title"
      className="scroll-mt-16 bg-[#F4F3FA] px-4 py-16 sm:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-6xl">
        <SectionHeading
          id="features-title"
          title={FEATURES_SECTION.title}
          intro={FEATURES_SECTION.intro}
        />
        <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <li
              key={feature.title}
              className="flex flex-col gap-3 rounded-3xl bg-white p-6 shadow-sm"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-[#E0E7FF] text-[#3730A3]">
                {FEATURE_ICONS[index]}
              </span>
              <h3 className="text-lg font-bold">{feature.title}</h3>
              <p className="text-[#3F3E4A]">{feature.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Trust() {
  return (
    <section
      id={SECTION_IDS.trust}
      aria-labelledby="trust-title"
      className="scroll-mt-16 bg-[#2E2A45] px-4 py-16 text-white sm:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <h2 id="trust-title" className="text-3xl font-bold text-balance">
            {TRUST_SECTION.title}
          </h2>
          <p className="mt-3 text-lg text-white/90">{TRUST_SECTION.intro}</p>
        </div>
        <ul className="mt-12 grid gap-6 md:grid-cols-3">
          {TRUST_POINTS.map((point) => (
            <li key={point.title} className="flex flex-col gap-2 rounded-3xl bg-white/10 p-6">
              <h3 className="text-lg font-bold">
                <span aria-hidden="true" className="mr-2 text-[#5EEAD4]">
                  ✓
                </span>
                {point.title}
              </h3>
              <p className="text-white/90">{point.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Accordéon sans JavaScript : un `<details>` par question. */
function Faq() {
  return (
    <section
      id={SECTION_IDS.faq}
      aria-labelledby="faq-title"
      className="scroll-mt-16 bg-white px-4 py-16 sm:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-3xl">
        <SectionHeading id="faq-title" title={FAQ_SECTION.title} />
        <div className="mt-10 flex flex-col gap-3">
          {FAQ.map((item) => (
            <details key={item.question} className="group rounded-2xl bg-[#F4F3FA] p-5">
              <summary
                className={`flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg text-lg font-bold marker:hidden [&::-webkit-details-marker]:hidden ${focus}`}
              >
                {item.question}
                <span
                  aria-hidden="true"
                  className="text-2xl text-[#4F46E5] transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="mt-3 text-[#3F3E4A]">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta({ signUpHref }: { signUpHref: string }) {
  return (
    <section
      aria-labelledby="final-title"
      className="bg-[#4F46E5] px-4 py-16 text-center text-white sm:px-8"
    >
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-4">
        <TeamIcon className="size-10" />
        <h2 id="final-title" className="text-3xl font-bold text-balance">
          {FINAL_CTA.title}
        </h2>
        <p className="text-lg text-white">{FINAL_CTA.text}</p>
        <a
          href={signUpHref}
          className="inline-flex items-center justify-center rounded-xl bg-white px-6 py-3 text-base font-bold text-[#3730A3] hover:bg-[#EEF2FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-sm:w-full"
        >
          {FINAL_CTA.cta}
        </a>
      </div>
    </section>
  );
}

function Footer({ signUpHref, signInHref }: { signUpHref: string; signInHref: string }) {
  return (
    <footer className="bg-[#1C1B22] px-4 py-10 text-white sm:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-lg font-bold">{FOOTER.brand}</p>
          <p className="text-sm text-white/80">{FOOTER.tagline}</p>
        </div>
        <nav aria-label={FOOTER.navLabel}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {[
              ...FOOTER_LINKS,
              { label: NAV_ACTIONS.signIn, href: signInHref },
              { label: NAV_ACTIONS.signUp, href: signUpHref },
            ].map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className="text-sm font-semibold text-white/90 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4]"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <p className="mx-auto mt-6 max-w-6xl text-sm text-white/80">{FOOTER.legal}</p>
    </footer>
  );
}

/** Landing page : composant serveur, aucune interactivité JavaScript (menu et accordéon en `<details>`, un seul petit composant client pour refermer le menu). */
export function LandingPage({
  signUpHref,
  signInHref,
}: {
  /** Adresses des pages Clerk, fournies par la route (`SIGN_UP_PATH`, `SIGN_IN_PATH`). */
  signUpHref: string;
  signInHref: string;
}) {
  return (
    <>
      <LandingHeader signUpHref={signUpHref} signInHref={signInHref} />
      <main id={SECTION_IDS.content} className="flex-1 text-[#1C1B22]">
        <Hero signUpHref={signUpHref} />
        <Steps signUpHref={signUpHref} />
        <Features />
        <Trust />
        <Faq />
        <FinalCta signUpHref={signUpHref} />
      </main>
      <Footer signUpHref={signUpHref} signInHref={signInHref} />
    </>
  );
}

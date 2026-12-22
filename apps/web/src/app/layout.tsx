import type { Metadata } from "next";
import { Geist_Mono, JetBrains_Mono, Plus_Jakarta_Sans, Space_Grotesk } from "next/font/google";
import { Suspense } from "react";
import { AuthRoot } from "./auth/auth-root";
import "./globals.css";

// Police auto-hébergée par next/font (aucun lien externe : la CSP n'a pas de `font-src` : les polices sont couvertes par `default-src 'self'`).
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const grotesk = Space_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
});

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Open Space",
  description: "Gérez vos agents Claude Code comme une entreprise, dans un open space en 3D.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      className={`${jakarta.variable} ${geistMono.variable} ${grotesk.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-surface2 text-ink">
        <Suspense fallback={null}>
          <AuthRoot>{children}</AuthRoot>
        </Suspense>
      </body>
    </html>
  );
}

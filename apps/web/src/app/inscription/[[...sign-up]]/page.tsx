import { SignUp } from "@clerk/nextjs";
import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { SIGN_IN_PATH, SIGN_UP_PATH } from "../../auth/access-decision";
import { AuthPage } from "../../auth/auth-page";
import { chooseAuthMode, missingClerkKeys } from "../../auth/auth-mode";
import { SetupClerk } from "../../auth/setup-clerk";

export const metadata: Metadata = { title: "Créer mon entreprise · Open Space" };

/** Inscription Clerk ; mêmes dégradations que la connexion. */
export default async function SignUpPage() {
  await connection();
  const mode = chooseAuthMode(process.env);
  if (mode === "dev-user") redirect("/");
  return (
    <AuthPage>
      {mode === "clerk" ? (
        <SignUp path={SIGN_UP_PATH} routing="path" signInUrl={SIGN_IN_PATH} />
      ) : (
        <SetupClerk missing={missingClerkKeys(process.env)} />
      )}
    </AuthPage>
  );
}

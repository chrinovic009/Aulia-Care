import PageMeta from "../../components/common/PageMeta";
import AuthLayout from "./AuthPageLayout";
import SignInForm from "../../components/auth/SignInForm";
import { tx } from "../../i18n";

export default function SignIn() {
  return (
    <>
      <PageMeta
        title={tx("Aulia Care | Connexion")}
        description={tx("Page de connexion pour Aulia Care, votre plateforme de gestion de clinique en ligne.")}
      />
      <AuthLayout>
        <SignInForm />
      </AuthLayout>
    </>
  );
}


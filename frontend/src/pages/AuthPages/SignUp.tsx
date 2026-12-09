import PageMeta from "../../components/common/PageMeta";
import AuthLayout from "./AuthPageLayout";
import SignUpForm from "../../components/auth/SignUpForm";
import { tx } from "../../i18n";

export default function SignUp() {
  return (
    <>
      <PageMeta
        title={tx("Aulia Care | Inscription")}
        description={tx("Page d'inscription pour Aulia Care, votre plateforme de gestion de clinique en ligne.")}
      />
      <AuthLayout>
        <SignUpForm />
      </AuthLayout>
    </>
  );
}


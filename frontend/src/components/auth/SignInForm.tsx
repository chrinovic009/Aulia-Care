import { FormEvent, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { EyeCloseIcon, EyeIcon } from "../../icons";
import { useAuth, getHomePath, canReturnTo } from "../../context/AuthContext";
import Label from "../form/Label";
import Input from "../form/input/InputField";
import Checkbox from "../form/input/Checkbox";
import Button from "../ui/button/Button";
import ForgotPasswordDialog from "./ForgotPasswordDialog";
import { tx, txn } from "../../i18n";

export default function SignInForm() {
  const { currentUser, login, logout, isLoading, error: contextError, otpRequired, restrictedAccount, clearRestrictedAccount } = useAuth();
  const [otp, setOtp] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const requestedPath = (location.state as { from?: { pathname?: string; search?: string; hash?: string } } | null)?.from;
  const returnPath = requestedPath?.pathname
    ? `${requestedPath.pathname}${requestedPath.search || ""}${requestedPath.hash || ""}`
    : null;
  const [showPassword, setShowPassword] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [isChecked, setIsChecked] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [blockedAccount, setBlockedAccount] = useState<typeof restrictedAccount>(null);

  // Redirection si déjà authentifié
  useEffect(() => {
    if (currentUser) {
      navigate(returnPath && canReturnTo(returnPath, currentUser.primaryRole) ? returnPath : getHomePath(currentUser), { replace: true });
    }
  }, [currentUser, navigate, returnPath]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (!identifier.trim() || !password.trim()) {
      setError("Veuillez remplir tous les champs");
      return;
    }

    try {
      const user = await login(identifier, password, otp || undefined);

      // The reason (wrong credentials, code required or wrong) is shown from the session context.
      if (!user) {
        setOtp("");
        return;
      }

      if (user.status && user.status !== "ACTIVE") {
        setBlockedAccount(user);
        logout();
        return;
      }

      console.log("✓ Connecté avec le rôle:", user.primaryRole);
      // The page left by the previous session is reopened only if it belongs to this role.
      navigate(returnPath && canReturnTo(returnPath, user.primaryRole) ? returnPath : getHomePath(user), { replace: true });
    } catch (err) {
      console.error(err);
      setError("Une erreur est survenue lors de la connexion.");
    }
  };

  const displayError = error || contextError;
  const restriction = blockedAccount || restrictedAccount;

  const closeRestriction = () => {
    setBlockedAccount(null);
    clearRestrictedAccount();
    logout();
    navigate("/signin", { replace: true });
  };

  return (
    <div className="flex flex-col flex-1">
      <div className="flex w-full max-w-md justify-center pt-4 mx-auto sm:pt-10 lg:hidden">
        <img className="dark:hidden" src="/images/logo/logo.png" alt={tx("Aulia Care")} width={160} />
        <img className="hidden dark:block" src="/images/logo/logo-dark.png" alt={tx("Aulia Care")} width={160} />
      </div>
      <div className="flex flex-col justify-start flex-1 w-full max-w-md pt-8 mx-auto sm:pt-16 lg:justify-center lg:pt-0">
        <div>
          <div className="mb-5 sm:mb-8">
            <h1 className="mb-2 font-semibold text-gray-800 text-title-sm dark:text-white/90 sm:text-title-md">
              {tx("Se connecter")}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {tx("Utilisez votre matricule ou votre email et votre mot de passe pour accéder à votre espace.")}
            </p>
          </div>
          <div>
            <form onSubmit={handleSubmit}>
              <div className="space-y-6">
                <div>
                  <Label>
                    {tx("Matricule ou mail")} <span className="text-error-500">*</span>
                  </Label>
                  <Input
                    value={identifier}
                    onChange={(event) => setIdentifier(event.target.value)}
                    placeholder={tx("Ex. : AUP-AC12026 ou nom@clinique.cd")}
                    disabled={isLoading}
                  />
                </div>
                <div>
                  <Label>
                    {tx("Mot de passe")} <span className="text-error-500">*</span>
                  </Label>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={tx("Entrez votre mot de passe")}
                      disabled={isLoading}
                    />
                    <span
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute z-30 -translate-y-1/2 cursor-pointer right-4 top-1/2"
                    >
                      {showPassword ? (
                        <EyeIcon className="fill-gray-500 dark:fill-gray-400 size-5" />
                      ) : (
                        <EyeCloseIcon className="fill-gray-500 dark:fill-gray-400 size-5" />
                      )}
                    </span>
                  </div>
                </div>
                {otpRequired ? (
                  <div>
                    <Label>
                      {tx("Code de vérification")} <span className="text-error-500">*</span>
                    </Label>
                    <Input type="text" value={otp} onChange={(event) => setOtp(event.target.value.replace(/[^\d]/g, "").slice(0, 6))} placeholder={tx("6 chiffres de votre application d’authentification")} disabled={isLoading} />
                  </div>
                ) : null}
                {displayError ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {txn(displayError)}
                  </div>
                ) : null}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Checkbox checked={isChecked} onChange={setIsChecked} />
                    <span className="block font-normal text-gray-700 text-theme-sm dark:text-gray-400">
                      {tx("Se souvenir de moi")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setForgotOpen(true)}
                    className="text-sm text-brand-500 hover:text-brand-600 dark:text-brand-400"
                  >
                    {tx("Mot de passe oublié ?")}
                  </button>
                </div>
                <div>
                  <Button 
                    className="w-full" 
                    size="sm" 
                    type="submit"
                    disabled={isLoading}
                  >
                    {isLoading ? tx("Connexion en cours...") : tx("Se connecter")}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
      {restriction ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-slate-950">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 9v4m0 4h.01M10.3 4.3 2.9 17.1A2 2 0 0 0 4.6 20h14.8a2 2 0 0 0 1.7-2.9L13.7 4.3a2 2 0 0 0-3.4 0Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <h2 className="mt-4 text-center text-xl font-semibold text-gray-900 dark:text-white">{tx("Compte non actif")}</h2>
            <p className="mt-2 text-center text-sm leading-6 text-gray-600 dark:text-gray-300">
              {tx("Votre compte est")} {restriction.status === "SUSPENDED" ? tx("suspendu") : tx("désactivé")}{tx(". Contactez l’administrateur de la clinique pour demander la réactivation de votre accès.")}
            </p>
            <button onClick={closeRestriction} className="mt-6 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">
              {tx("OK")}
            </button>
          </div>
        </div>
      ) : null}
      {forgotOpen && <ForgotPasswordDialog initialIdentifier={identifier} onClose={() => setForgotOpen(false)} />}
    </div>
  );
}

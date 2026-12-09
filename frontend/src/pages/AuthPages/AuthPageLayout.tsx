import React from "react";
import GridShape from "../../components/common/GridShape";
import { Link } from "react-router-dom";
import ThemeTogglerTwo from "../../components/common/ThemeTogglerTwo";
import LanguageSwitcher from "../../components/common/LanguageSwitcher";
import { tx } from "../../i18n";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative p-6 bg-white z-1 dark:bg-gray-900 sm:p-0">
      <div className="relative flex flex-col justify-center w-full min-h-[100dvh] lg:h-screen lg:flex-row dark:bg-gray-900 sm:p-0">
        {children}
        <div className="items-center hidden w-full h-full lg:w-1/2 bg-brand-950 dark:bg-white/5 lg:grid">
          <div className="relative flex items-center justify-center z-1">
            {/* <!-- ===== Common Grid Shape Start ===== --> */}
            <GridShape />
            <div className="flex flex-col items-center max-w-xs">
              <Link to="/" className="block mb-4">
                <img
                  width={230}
                  height={48}
                  src="/images/logo/logo-dark.png"
                  alt={tx("Logo")}
                />
              </Link>
              <p className="text-center text-gray-400 dark:text-white/60">
                {tx("Bienvenue sur notre plateforme médicale. Connectez-vous pour accéder à vos rendez-vous, gérer les dossiers patients et bien plus encore.")}
              </p>
            </div>
          </div>
        </div>
        <div className="fixed z-50 bottom-4 right-4 flex items-center gap-2 sm:bottom-6 sm:right-6">
          <LanguageSwitcher compact />
          <ThemeTogglerTwo />
        </div>
      </div>
    </div>
  );
}

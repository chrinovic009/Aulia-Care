import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/aulia-motion.css";
import "./styles/aulia-polish.css";
import "swiper/swiper-bundle.css";
import "flatpickr/dist/flatpickr.css";
import App from "./App.tsx";
import { AppWrapper } from "./components/common/PageMeta.tsx";
import { ThemeProvider } from "./context/ThemeContext.tsx";
import { AuthProvider } from "./context/AuthContext.tsx";
import { RealtimeProvider } from "./context/RealtimeContext.tsx";
import { registerSW } from "virtual:pwa-register";
import { installCsrfFetchInterceptor } from "./config/csrfFetch.ts";
import { ActionFeedbackProvider } from "./components/common/ActionFeedbackProvider.tsx";
import { PlatformLayersProvider } from "./context/PlatformLayersContext.tsx";
import { ClinicModulesProvider } from "./context/ClinicModulesContext";
import SessionLock from "./components/auth/SessionLock.tsx";
import PasswordChangeGate from "./components/auth/PasswordChangeGate.tsx";
import AnimaOrb from "./components/anima/AnimaOrb.tsx";
import { initLanguage } from "./i18n";

installCsrfFetchInterceptor();

registerSW({
  immediate: true,
});

void initLanguage().then(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <PlatformLayersProvider>
        <ClinicModulesProvider>
          <RealtimeProvider>
            <ActionFeedbackProvider>
              <AppWrapper>
                <PasswordChangeGate>
                  <App />
                </PasswordChangeGate>
                <SessionLock />
                <AnimaOrb />
              </AppWrapper>
            </ActionFeedbackProvider>
          </RealtimeProvider>
        </ClinicModulesProvider>
        </PlatformLayersProvider>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
));

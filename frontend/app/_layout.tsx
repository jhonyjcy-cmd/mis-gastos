import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { I18nProvider } from "@/src/i18n";
import { BudgetProvider } from "@/src/state/budget";
import { WalletsProvider } from "@/src/state/wallets";
import { RemoteConfigProvider } from "@/src/state/remoteConfig";
import { LegalConsentProvider } from "@/src/state/legalConsent";
import { LegalConsentModal } from "@/src/components/LegalConsentModal";
import { loadLiveRates } from "@/src/utils/exchangeRates";
import { initFirebase } from "@/src/services/firebase";
import { useOtaUpdates } from "@/src/utils/ota";

export default function RootLayout() {
  // Hydrate the live FX rates table ASAP on cold boot. Cache replay is
  // instant; the network refresh happens in the background and silently
  // falls back to the cached / bundled table if offline. We never await
  // this in render because COP_PER_UNIT is synchronous and already
  // populated with sensible defaults.
  //
  // We ALSO trigger Firebase init eagerly so the very first
  // `useRemoteConfig()` consumer doesn't have to wait for `initializeApp`
  // — when the credentials are still placeholders this is a no-op.
  useEffect(() => {
    loadLiveRates();
    initFirebase();
  }, []);

  // Wire OTA updates. Auto-applies new bundles on launch + foreground
  // transition. No-op in Expo Go / web.
  useOtaUpdates({ silent: true });

  return (
    <SafeAreaProvider>
      <I18nProvider>
        <RemoteConfigProvider>
          <LegalConsentProvider>
            <BudgetProvider>
              <WalletsProvider>
                <StatusBar style="light" />
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: "#050505" },
                    animation: "fade",
                  }}
                >
                  <Stack.Screen name="index" />
                  <Stack.Screen name="processing" />
                  <Stack.Screen name="settings" options={{ presentation: "modal" }} />
                  <Stack.Screen name="edit" options={{ presentation: "modal" }} />
                </Stack>
                {/* Renders nothing once the user has accepted; on the
                    very first launch it covers the entire screen with
                    an undismissable consent gate. Mounted as the LAST
                    child so it paints above every Stack screen. */}
                <LegalConsentModal />
              </WalletsProvider>
            </BudgetProvider>
          </LegalConsentProvider>
        </RemoteConfigProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}

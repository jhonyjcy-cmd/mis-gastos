import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { I18nProvider } from "@/src/i18n";
import { BudgetProvider } from "@/src/state/budget";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <BudgetProvider>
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
        </BudgetProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}

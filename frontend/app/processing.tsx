import { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Alert } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useI18n } from "@/src/i18n";
import { useWallets } from "@/src/state/wallets";
import { formatMoney, formatMoneyNative, formatDate } from "@/src/utils/format";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
  cancelAnimation,
} from "react-native-reanimated";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function Processing() {
  const router = useRouter();
  const params = useLocalSearchParams<{ image?: string }>();
  const { t, lang, catLabel, currency, locale, region } = useI18n();
  const { walletByCurrency, wallets } = useWallets();
  const [stage, setStage] = useState<"loading" | "success" | "error">(
    "loading"
  );
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [result, setResult] = useState<{
    monto: number;
    comercio: string;
    categoria: string;
    fecha: string;
    detected_currency?: string;
  } | null>(null);

  const scale = useSharedValue(1);
  const glow = useSharedValue(0.4);
  const rotate = useSharedValue(0);

  useEffect(() => {
    scale.value = withRepeat(
      withSequence(
        withTiming(1.15, { duration: 900, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );
    glow.value = withRepeat(
      withSequence(
        withTiming(0.9, { duration: 900 }),
        withTiming(0.4, { duration: 900 })
      ),
      -1,
      false
    );
    rotate.value = withRepeat(
      withTiming(360, { duration: 3500, easing: Easing.linear }),
      -1,
      false
    );
    return () => {
      cancelAnimation(scale);
      cancelAnimation(glow);
      cancelAnimation(rotate);
    };
  }, [scale, glow, rotate]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: glow.value,
  }));
  const rotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value}deg` }],
  }));

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!params.image) {
        setStage("error");
        setErrorMsg(t.noImage);
        return;
      }
      try {
        // Resolve the wallet that matches the user's active region. We
        // prefer the wallet whose currency matches, fall back to the
        // default wallet if nothing matches yet (e.g. cold install).
        const targetCcy = (region?.currency || currency || "COP").toUpperCase();
        const wallet =
          walletByCurrency(targetCcy) ||
          wallets.find((w) => w.is_default) ||
          wallets[0];
        const r = await fetch(`${BACKEND}/api/process-receipt`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            image_base64: params.image,
            lang,
            wallet_id: wallet?.id,
            currency: wallet?.currency || targetCcy,
          }),
        });
        const body = await r.json();
        if (cancelled) return;
        if (!r.ok) {
          setStage("error");
          setErrorMsg(body?.detail || t.aiError);
          return;
        }
        setResult(body.extracted);
        setStage("success");
        setTimeout(() => {
          if (!cancelled) router.replace("/");
        }, 1800);
      } catch (e: any) {
        if (cancelled) return;
        setStage("error");
        setErrorMsg(String(e?.message || e));
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [params.image, router]);

  return (
    <View style={styles.container}>
      {stage === "loading" && (
        <>
          <View style={styles.animWrapper}>
            <Animated.View style={[styles.glow, pulseStyle]} />
            <Animated.View style={[styles.ring, rotateStyle]} />
            <View style={styles.iconCircle}>
              <Ionicons name="sparkles" size={42} color="#8B5CF6" />
            </View>
          </View>
          <Text testID="loading-text" style={styles.loadingText}>
            {t.loadingTitle}
          </Text>
          <Text style={styles.subText}>
            {t.loadingSub}
          </Text>
        </>
      )}

      {stage === "success" && result && (
        <View style={styles.resultBox} testID="success-box">
          <View style={styles.successIcon}>
            <Ionicons name="checkmark" size={40} color="#39FF14" />
          </View>
          <Text style={styles.successTitle}>{t.receiptSaved}</Text>
          <View style={styles.resultRow}>
            <Text style={styles.resultLabel}>{t.merchant}</Text>
            <Text style={styles.resultValue}>{result.comercio}</Text>
          </View>
          <View style={styles.resultRow}>
            <Text style={styles.resultLabel}>{t.category}</Text>
            <Text style={styles.resultValue}>{catLabel(result.categoria)}</Text>
          </View>
          <View style={styles.resultRow}>
            <Text style={styles.resultLabel}>{t.date}</Text>
            <Text style={styles.resultValue}>
              {formatDate(result.fecha, locale)}
            </Text>
          </View>
          <View style={styles.resultRow}>
            <Text style={styles.resultLabel}>{t.amount}</Text>
            <Text style={[styles.resultValue, { color: "#39FF14" }]}>
              {/* Render in the wallet's NATIVE currency (the one the AI
                  detected from the receipt) — formatMoneyNative does NOT
                  apply COP-base conversion, so 88.03 USD stays 88.03 USD
                  instead of being divided by the COP→USD exchange rate. */}
              {formatMoneyNative(
                result.monto,
                lang,
                result.detected_currency || currency,
              )}
            </Text>
          </View>
        </View>
      )}

      {stage === "error" && (
        <View style={styles.errorBox} testID="error-box">
          <Ionicons name="alert-circle" size={56} color="#EF4444" />
          <Text style={styles.errorTitle}>{t.oopsError}</Text>
          <Text style={styles.errorMsg}>{errorMsg}</Text>
          <TouchableOpacity
            testID="error-back-btn"
            onPress={() => router.replace("/")}
            style={styles.backBtn}
          >
            <Text style={styles.backBtnText}>{t.backToDashboard}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#050505",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  animWrapper: {
    width: 180,
    height: 180,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 36,
  },
  glow: {
    position: "absolute",
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: "rgba(139,92,246,0.35)",
  },
  ring: {
    position: "absolute",
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
    borderColor: "transparent",
    borderTopColor: "#8B5CF6",
    borderRightColor: "#A78BFA",
  },
  iconCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: "#0F0F13",
    borderWidth: 1,
    borderColor: "#27272A",
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    color: "#8B5CF6",
    fontSize: 18,
    fontWeight: "600",
    textAlign: "center",
    letterSpacing: 0.5,
  },
  subText: { color: "#71717A", fontSize: 13, marginTop: 8 },
  resultBox: {
    width: "100%",
    backgroundColor: "#0F0F13",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 24,
  },
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(57,255,20,0.12)",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 14,
  },
  successTitle: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 20,
  },
  resultRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(39,39,42,0.5)",
  },
  resultLabel: { color: "#71717A", fontSize: 13 },
  resultValue: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  errorBox: { alignItems: "center", padding: 12 },
  errorTitle: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
    marginTop: 14,
  },
  errorMsg: {
    color: "#A1A1AA",
    fontSize: 14,
    textAlign: "center",
    marginTop: 10,
    paddingHorizontal: 20,
  },
  backBtn: {
    marginTop: 28,
    backgroundColor: "#8B5CF6",
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 14,
  },
  backBtnText: { color: "#FFFFFF", fontWeight: "700" },
});

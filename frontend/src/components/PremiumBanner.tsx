/**
 * PremiumBanner — top-of-dashboard promotion driven 100 % by Firebase
 * Remote Config. The banner is invisible by default; ops can flip
 * `premium_banner.enabled = true` in the Firebase console to push a
 * campaign in real time, and copy / CTA / deep-link land on every
 * device within ~15 minutes (or instantly on the next foreground).
 *
 * Why this is wired through `usePremiumBanner()` and not raw env-vars:
 *   • The product team rotates promos weekly. They MUST be able to
 *     ship copy without a TestFlight release.
 *   • A safe boolean kill-switch (`enabled`) keeps a buggy launch
 *     from being permanent — they can roll back in one click.
 */
import { useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { usePremiumBanner } from "@/src/state/remoteConfig";

export default function PremiumBanner() {
  const cfg = usePremiumBanner();

  // Trim defensively so a stray "  " in the console never renders a
  // ghostly empty band.
  const title = (cfg?.title || "").trim();
  const subtitle = (cfg?.subtitle || "").trim();
  const cta = (cfg?.cta || "").trim();

  // Don't render anything when the kill-switch is off OR when the
  // payload is incomplete. Defaulting to "invisible" is critical:
  // a broken Remote Config row should NEVER force-show a banner.
  const visible = useMemo(() => {
    return Boolean(cfg && cfg.enabled && title);
  }, [cfg, title]);

  if (!visible) return null;

  const onPress = () => {
    const url = (cfg?.url || "").trim();
    if (!url) return;
    Linking.openURL(url).catch(() => {
      // Swallow — opening external URLs can fail on iOS if the
      // scheme isn't allow-listed. We don't want to crash the UI
      // for a marketing tap.
    });
  };

  return (
    <TouchableOpacity
      testID="premium-banner"
      activeOpacity={0.85}
      onPress={onPress}
      disabled={!cfg?.url}
      style={styles.touch}
    >
      <LinearGradient
        colors={["#7C3AED", "#A855F7", "#EC4899"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.banner}
      >
        <View style={styles.iconWrap}>
          <Ionicons name="diamond" size={20} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {cta ? (
          <View style={styles.ctaPill}>
            <Text style={styles.ctaText} numberOfLines={1}>
              {cta}
            </Text>
            <Ionicons name="arrow-forward" size={14} color="#7C3AED" />
          </View>
        ) : null}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  touch: {
    marginBottom: 16,
    borderRadius: 16,
    overflow: "hidden",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    gap: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  subtitle: { color: "#F3E8FF", fontSize: 12, marginTop: 1 },
  ctaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  ctaText: { color: "#7C3AED", fontSize: 12, fontWeight: "800" },
});

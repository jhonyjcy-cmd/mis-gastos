import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useI18n } from "@/src/i18n";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

type AdviceData = {
  advice: string;
  spent: number;
  budget: number;
  pace: number;
  day_of_month: number;
  days_in_month: number;
  days_remaining: number;
  transactions: number;
};

const FALLBACK = {
  es: {
    title: "Consejo de la IA",
    thinking: "Analizando tu ritmo de gasto...",
    empty:
      "Registra algunos gastos del mes para que la IA pueda darte consejos personalizados.",
    refresh: "Actualizar",
    badge: "BETA",
  },
  en: {
    title: "AI Advice",
    thinking: "Analyzing your spending pace...",
    empty:
      "Log a few expenses this month so the AI can give you personalised advice.",
    refresh: "Refresh",
    badge: "BETA",
  },
  ar: {
    title: "نصيحة الذكاء الاصطناعي",
    thinking: "جاري تحليل وتيرة إنفاقك...",
    empty:
      "سجل بعض المصاريف هذا الشهر حتى يقدم لك الذكاء الاصطناعي نصائح مخصصة.",
    refresh: "تحديث",
    badge: "بيتا",
  },
};

function tt(lang: string) {
  if (lang === "es") return FALLBACK.es;
  if (lang === "ar") return FALLBACK.ar;
  return FALLBACK.en;
}

type Props = {
  // The dashboard already computes spent + monto rows. We use them ONLY to
  // decide when to auto-refresh (i.e. when the underlying numbers change).
  refreshKey?: string | number;
};

export default function AdviceCard({ refreshKey }: Props) {
  const { lang } = useI18n();
  const [data, setData] = useState<AdviceData | null>(null);
  const [loading, setLoading] = useState(false);
  const strings = tt(lang);

  const fetchAdvice = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${BACKEND}/api/advice?lang=${lang}`);
      const j = await r.json();
      setData(j);
    } catch (e) {
      console.log("advice fetch error", e);
    } finally {
      setLoading(false);
    }
    // Re-run when language changes so the advice text gets re-translated.
  }, [lang]);

  useEffect(() => {
    fetchAdvice();
  }, [fetchAdvice, refreshKey]);

  const projection =
    data && data.budget > 0
      ? Math.round((data.pace / data.budget) * 100)
      : 0;
  const overspending = projection > 100;
  const accent = overspending ? "#EF4444" : "#39FF14";

  return (
    <LinearGradient
      colors={["rgba(139,92,246,0.18)", "rgba(167,139,250,0.06)"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.card}
    >
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="sparkles" size={18} color="#A78BFA" />
        </View>
        <Text style={styles.title}>{strings.title}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{strings.badge}</Text>
        </View>
        <TouchableOpacity
          testID="refresh-advice-btn"
          onPress={fetchAdvice}
          disabled={loading}
          style={styles.refreshBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          {loading ? (
            <ActivityIndicator color="#A78BFA" size="small" />
          ) : (
            <MaterialIcons name="refresh" size={18} color="#A78BFA" />
          )}
        </TouchableOpacity>
      </View>

      {loading && !data ? (
        <Text style={styles.bodyDim}>{strings.thinking}</Text>
      ) : data?.advice ? (
        <Text style={styles.body}>{data.advice}</Text>
      ) : (
        <Text style={styles.bodyDim}>{strings.empty}</Text>
      )}

      {data && data.transactions > 0 ? (
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>
              {lang === "es" ? "PROYECCIÓN" : "PROJECTION"}
            </Text>
            <Text style={[styles.statValue, { color: accent }]}>{projection}%</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>
              {lang === "es" ? "DÍAS RESTANTES" : "DAYS LEFT"}
            </Text>
            <Text style={styles.statValue}>{data.days_remaining}</Text>
          </View>
        </View>
      ) : null}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.35)",
    padding: 18,
    marginBottom: 18,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    gap: 10,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(139,92,246,0.18)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.5,
    flex: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: "rgba(167,139,250,0.25)",
    borderWidth: 1,
    borderColor: "rgba(167,139,250,0.6)",
  },
  badgeText: {
    color: "#C4B5FD",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
  },
  refreshBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    color: "#E4E4E7",
    fontSize: 14,
    lineHeight: 20,
  },
  bodyDim: {
    color: "#A1A1AA",
    fontSize: 13,
    lineHeight: 19,
    fontStyle: "italic",
  },
  statsRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 14,
  },
  statBox: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.25)",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "rgba(63,63,70,0.6)",
  },
  statLabel: {
    color: "#71717A",
    fontSize: 9,
    letterSpacing: 1,
    fontWeight: "700",
  },
  statValue: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "700",
    marginTop: 4,
  },
});

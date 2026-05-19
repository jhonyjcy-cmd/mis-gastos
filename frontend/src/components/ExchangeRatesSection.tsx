/**
 * Settings → "Live FX rates" panel.
 *
 * Shows the user how the app converts their COP balance into their
 * active display currency, when the rates were last fetched, and gives
 * them a one-tap "Update now" button. We deliberately keep this
 * self-contained (no extra strings in the i18n dictionary) so the
 * feature can ship without touching the 10-language translation file.
 */
import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useI18n } from "@/src/i18n";
import {
  COP_PER_UNIT,
  getRatesUpdatedAt,
  getRatesSource,
  symbolForCcy,
} from "@/src/utils/currency";
import { forceRefreshLiveRates } from "@/src/utils/exchangeRates";
import { formatDateTime } from "@/src/utils/format";

type Lang =
  | "es"
  | "en"
  | "fr"
  | "de"
  | "pt"
  | "it"
  | "ja"
  | "zh"
  | "ko"
  | "ru"
  | "ar";

interface Strings {
  title: string;
  subtitle: string;
  liveBadge: string;
  cacheBadge: string;
  fallbackBadge: string;
  refresh: string;
  refreshing: string;
  refreshed: string;
  failed: string;
  never: string;
  lastUpdated: string;
  rateLine: (target: string, val: string) => string;
}

const STR: Record<Lang, Strings> = {
  en: {
    title: "Live Exchange Rates",
    subtitle:
      "Conversions use the latest market rates from open.er-api.com, refreshed automatically every 6 hours.",
    liveBadge: "LIVE",
    cacheBadge: "CACHED",
    fallbackBadge: "OFFLINE",
    refresh: "Refresh now",
    refreshing: "Refreshing…",
    refreshed: "Rates updated.",
    failed: "Could not reach the rates service. Showing the last known values.",
    never: "—",
    lastUpdated: "Last updated:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  es: {
    title: "Tipos de Cambio en Vivo",
    subtitle:
      "Las conversiones usan tipos de cambio reales obtenidos de open.er-api.com, actualizados automáticamente cada 6 horas.",
    liveBadge: "EN VIVO",
    cacheBadge: "EN CACHÉ",
    fallbackBadge: "SIN CONEXIÓN",
    refresh: "Actualizar ahora",
    refreshing: "Actualizando…",
    refreshed: "Tipos de cambio actualizados.",
    failed: "No se pudo contactar el servicio. Mostrando los últimos valores conocidos.",
    never: "—",
    lastUpdated: "Última actualización:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  fr: {
    title: "Taux de change en direct",
    subtitle:
      "Les conversions utilisent les taux du marché récupérés sur open.er-api.com, actualisés automatiquement toutes les 6 heures.",
    liveBadge: "DIRECT",
    cacheBadge: "CACHE",
    fallbackBadge: "HORS LIGNE",
    refresh: "Actualiser maintenant",
    refreshing: "Actualisation…",
    refreshed: "Taux mis à jour.",
    failed: "Service indisponible. Affichage des dernières valeurs connues.",
    never: "—",
    lastUpdated: "Dernière mise à jour :",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  de: {
    title: "Aktuelle Wechselkurse",
    subtitle:
      "Umrechnungen verwenden Live-Kurse von open.er-api.com, alle 6 Stunden automatisch aktualisiert.",
    liveBadge: "LIVE",
    cacheBadge: "ZWISCHENGESPEICHERT",
    fallbackBadge: "OFFLINE",
    refresh: "Jetzt aktualisieren",
    refreshing: "Aktualisiere…",
    refreshed: "Kurse aktualisiert.",
    failed: "Dienst nicht erreichbar. Letzte bekannte Werte werden angezeigt.",
    never: "—",
    lastUpdated: "Zuletzt aktualisiert:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  pt: {
    title: "Câmbio ao Vivo",
    subtitle:
      "Conversões usam taxas reais de open.er-api.com, atualizadas automaticamente a cada 6 horas.",
    liveBadge: "AO VIVO",
    cacheBadge: "EM CACHE",
    fallbackBadge: "OFFLINE",
    refresh: "Atualizar agora",
    refreshing: "Atualizando…",
    refreshed: "Taxas atualizadas.",
    failed: "Serviço indisponível. Mostrando os últimos valores conhecidos.",
    never: "—",
    lastUpdated: "Última atualização:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  it: {
    title: "Tassi di cambio in tempo reale",
    subtitle:
      "Le conversioni usano tassi di mercato da open.er-api.com, aggiornati automaticamente ogni 6 ore.",
    liveBadge: "LIVE",
    cacheBadge: "CACHE",
    fallbackBadge: "OFFLINE",
    refresh: "Aggiorna ora",
    refreshing: "Aggiornamento…",
    refreshed: "Tassi aggiornati.",
    failed: "Servizio non raggiungibile. Mostro gli ultimi valori conosciuti.",
    never: "—",
    lastUpdated: "Ultimo aggiornamento:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  ja: {
    title: "ライブ為替レート",
    subtitle:
      "open.er-api.com の最新レートで換算しています。6時間ごとに自動更新。",
    liveBadge: "ライブ",
    cacheBadge: "キャッシュ",
    fallbackBadge: "オフライン",
    refresh: "今すぐ更新",
    refreshing: "更新中…",
    refreshed: "レートを更新しました。",
    failed: "サービスに接続できません。最後に取得した値を表示します。",
    never: "—",
    lastUpdated: "最終更新:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  zh: {
    title: "实时汇率",
    subtitle: "使用 open.er-api.com 的最新市场汇率,每 6 小时自动刷新。",
    liveBadge: "实时",
    cacheBadge: "缓存",
    fallbackBadge: "离线",
    refresh: "立即刷新",
    refreshing: "刷新中…",
    refreshed: "汇率已更新。",
    failed: "服务不可用,显示最后已知的汇率。",
    never: "—",
    lastUpdated: "最近更新:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  ko: {
    title: "실시간 환율",
    subtitle:
      "open.er-api.com의 시장 환율을 사용합니다. 6시간마다 자동 새로 고침됩니다.",
    liveBadge: "실시간",
    cacheBadge: "캐시",
    fallbackBadge: "오프라인",
    refresh: "지금 새로 고침",
    refreshing: "새로 고치는 중…",
    refreshed: "환율이 업데이트되었습니다.",
    failed: "서비스에 연결할 수 없습니다. 마지막 값을 표시합니다.",
    never: "—",
    lastUpdated: "마지막 업데이트:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  ru: {
    title: "Курсы валют в реальном времени",
    subtitle:
      "Конвертация использует актуальные курсы с open.er-api.com, обновляются автоматически каждые 6 часов.",
    liveBadge: "ЛАЙВ",
    cacheBadge: "КЕШ",
    fallbackBadge: "ОФФЛАЙН",
    refresh: "Обновить сейчас",
    refreshing: "Обновление…",
    refreshed: "Курсы обновлены.",
    failed: "Сервис недоступен. Показаны последние известные значения.",
    never: "—",
    lastUpdated: "Последнее обновление:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
  ar: {
    title: "أسعار الصرف الحية",
    subtitle:
      "تستخدم التحويلات أحدث أسعار السوق من open.er-api.com، ويتم تحديثها تلقائيًا كل 6 ساعات.",
    liveBadge: "مباشر",
    cacheBadge: "مخزَّن",
    fallbackBadge: "بدون اتصال",
    refresh: "تحديث الآن",
    refreshing: "جارٍ التحديث…",
    refreshed: "تم تحديث الأسعار.",
    failed: "تعذر الوصول إلى الخدمة. يتم عرض آخر قيم معروفة.",
    never: "—",
    lastUpdated: "آخر تحديث:",
    rateLine: (target, val) => `1 ${target} = ${val} COP`,
  },
};

function pickStrings(lang: string): Strings {
  return STR[lang as Lang] || STR.en;
}

/** Pretty-print a COP-per-unit rate so the user can sanity-check it. */
function formatRate(value: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

export default function ExchangeRatesSection() {
  const { lang, currency, locale } = useI18n();
  const s = pickStrings(lang);
  const [busy, setBusy] = useState(false);
  // We deliberately store a counter to force re-render after a refresh —
  // the rate table lives in module-scope so React can't observe it.
  const [tick, setTick] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Force a tick on mount so any rates loaded by the root layout get
  // reflected here even if this screen was rendered first.
  useEffect(() => {
    setTick((t) => t + 1);
  }, []);

  const updatedAt = getRatesUpdatedAt();
  const source = getRatesSource();
  const rate = COP_PER_UNIT[currency] ?? 1;
  const symbol = symbolForCcy(currency).trim() || currency;

  const onRefresh = async () => {
    if (busy) return;
    setBusy(true);
    setStatusMsg(null);
    const ok = await forceRefreshLiveRates();
    setBusy(false);
    setTick((t) => t + 1);
    setStatusMsg(ok ? s.refreshed : s.failed);
    // Auto-clear status after a few seconds so it doesn't linger.
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const badge =
    source === "live"
      ? { text: s.liveBadge, color: "#39FF14", bg: "rgba(57,255,20,0.12)", border: "rgba(57,255,20,0.45)" }
      : source === "cache"
        ? { text: s.cacheBadge, color: "#A78BFA", bg: "rgba(167,139,250,0.12)", border: "rgba(167,139,250,0.45)" }
        : { text: s.fallbackBadge, color: "#F59E0B", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.45)" };

  // Suppress the unused-tick warning by reading it once.
  void tick;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="trending-up" size={22} color="#39FF14" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{s.title}</Text>
        </View>
        <View
          style={[
            styles.badge,
            { backgroundColor: badge.bg, borderColor: badge.border },
          ]}
        >
          <Text style={[styles.badgeText, { color: badge.color }]}>
            {badge.text}
          </Text>
        </View>
      </View>

      <Text style={styles.subtitle}>{s.subtitle}</Text>

      {/* Big "1 USD = N COP" line lets the user verify the rate at a
          glance. We hide it when the active currency IS the base because
          "1 COP = 1.00 COP" would be confusing. */}
      {currency !== "COP" ? (
        <View style={styles.rateBox}>
          <Text style={styles.rateAmount}>
            {s.rateLine(`${symbol} ${currency}`, formatRate(rate, locale))}
          </Text>
        </View>
      ) : (
        <View style={styles.rateBox}>
          <Text style={styles.rateAmount}>COP — base currency</Text>
        </View>
      )}

      <View style={styles.metaRow}>
        <Text style={styles.metaLabel}>{s.lastUpdated}</Text>
        <Text style={styles.metaValue}>
          {updatedAt > 0 ? formatDateTime(new Date(updatedAt), locale) : s.never}
        </Text>
      </View>

      <TouchableOpacity
        testID="refresh-fx-btn"
        onPress={onRefresh}
        disabled={busy}
        style={[styles.refreshBtn, busy && { opacity: 0.6 }]}
        activeOpacity={0.85}
      >
        {busy ? (
          <ActivityIndicator color="#39FF14" />
        ) : (
          <Ionicons name="refresh" size={18} color="#39FF14" />
        )}
        <Text style={styles.refreshText}>
          {busy ? s.refreshing : s.refresh}
        </Text>
      </TouchableOpacity>

      {statusMsg ? (
        <Text style={styles.status}>{statusMsg}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#0F0F13",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 16,
    marginTop: 24,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(57,255,20,0.12)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  subtitle: {
    color: "#A1A1AA",
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  rateBox: {
    backgroundColor: "#050505",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1F1F23",
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center",
    marginBottom: 12,
  },
  rateAmount: {
    color: "#39FF14",
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  metaLabel: { color: "#71717A", fontSize: 12 },
  metaValue: { color: "#E4E4E7", fontSize: 12, fontWeight: "600" },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(57,255,20,0.10)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.45)",
    paddingVertical: 12,
    borderRadius: 12,
  },
  refreshText: { color: "#39FF14", fontSize: 14, fontWeight: "700" },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  badgeText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  status: {
    color: "#A1A1AA",
    fontSize: 12,
    marginTop: 10,
    textAlign: "center",
  },
});

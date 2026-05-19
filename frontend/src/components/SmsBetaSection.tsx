import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  Alert,
} from "react-native";
import { MaterialIcons, Ionicons } from "@expo/vector-icons";
import { useI18n } from "@/src/i18n";
import { useWallets } from "@/src/state/wallets";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

const FALLBACK = {
  es: {
    title: "Detector Bancario",
    badge: "BETA",
    subtitle:
      "Pega un SMS o notificación bancaria y la IA registrará el gasto automáticamente.",
    placeholder:
      "Ej: BANCOLOMBIA Compra por $45.300 en RAPPI 15/05 19:48",
    parseBtn: "Procesar mensaje",
    simLabel: "Modo simulación",
    simHelp: "Genera un cargo de prueba cada 45 segundos.",
    parsed: "Gasto detectado y registrado",
    parseError: "No se pudo interpretar el mensaje.",
    empty: "Pega un mensaje primero.",
    note: "iOS no permite leer SMS reales. Esta versión es para demos.",
  },
  en: {
    title: "Bank Notification Parser",
    badge: "BETA",
    subtitle:
      "Paste a bank SMS / push notification and the AI will log the expense automatically.",
    placeholder:
      "E.g. CHASE Purchase $45.30 at SUBWAY 05/15 19:48",
    parseBtn: "Parse message",
    simLabel: "Simulation mode",
    simHelp: "Generates a test charge every 45 seconds.",
    parsed: "Expense detected and saved",
    parseError: "Could not parse the message.",
    empty: "Paste a message first.",
    note: "iOS forbids reading real SMS. This version is for demos.",
  },
  ar: {
    title: "محلل إشعارات البنك",
    badge: "بيتا",
    subtitle:
      "الصق رسالة SMS أو إشعار بنكي وسيقوم الذكاء الاصطناعي بتسجيل المصروف تلقائيًا.",
    placeholder:
      "مثال: ENBD شراء بقيمة ٤٥.٣٠ درهم في كارفور ١٥/٠٥ ١٩:٤٨",
    parseBtn: "تحليل الرسالة",
    simLabel: "وضع المحاكاة",
    simHelp: "ينشئ معاملة تجريبية كل ٤٥ ثانية.",
    parsed: "تم رصد المصروف وتسجيله",
    parseError: "تعذر تحليل الرسالة.",
    empty: "الصق الرسالة أولاً.",
    note: "نظام iOS لا يسمح بقراءة SMS حقيقية. هذه النسخة للعرض التوضيحي.",
  },
};

const SAMPLE_SMS = [
  "BANCOLOMBIA Compra por $25.900 en EXITO 15/05 15:32",
  "BBVA: Cargo $12.500 STARBUCKS 14/05 09:15",
  "Banco Falabella Compra $45.300 RAPPI 12/05 19:48",
  "Banamex: $230.50 OXXO 22/05 20:11",
  "Visa Netflix charge $89.99 01/05",
  "Itau Compra $32.000 Uber 11/05 22:30",
];

function tt(lang: string) {
  if (lang === "es") return FALLBACK.es;
  if (lang === "ar") return FALLBACK.ar;
  return FALLBACK.en;
}

type Props = {
  onParsed?: () => void;
};

export default function SmsBetaSection({ onParsed }: Props) {
  const { lang, t, region, currency } = useI18n();
  const { walletByCurrency, wallets } = useWallets();
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [simOn, setSimOn] = useState(false);
  const [tick, setTick] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const strings = tt(lang);

  const parse = async (raw: string, silent = false) => {
    const value = raw.trim();
    if (!value) {
      if (!silent) Alert.alert(strings.title, strings.empty);
      return false;
    }
    if (!silent) setLoading(true);
    try {
      const targetCcy = (region?.currency || currency || "COP").toUpperCase();
      const wallet =
        walletByCurrency(targetCcy) ||
        wallets.find((w) => w.is_default) ||
        wallets[0];
      const r = await fetch(`${BACKEND}/api/parse-sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sms_text: value,
          lang,
          wallet_id: wallet?.id,
          currency: wallet?.currency || targetCcy,
        }),
      });
      if (!r.ok) throw new Error("server");
      if (!silent) {
        setText("");
        Alert.alert(strings.title, strings.parsed);
      }
      if (onParsed) onParsed();
      return true;
    } catch {
      if (!silent) Alert.alert(t.errorTitle, strings.parseError);
      return false;
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Demo simulation: every 45 s feed a random SMS through the same endpoint.
  useEffect(() => {
    if (!simOn) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }
    intervalRef.current = setInterval(() => {
      const sample = SAMPLE_SMS[Math.floor(Math.random() * SAMPLE_SMS.length)];
      parse(sample, true).then(() => setTick((x) => x + 1));
    }, 45000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simOn]);

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <MaterialIcons name="sms" size={20} color="#39FF14" />
        </View>
        <Text style={styles.title}>{strings.title}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{strings.badge}</Text>
        </View>
      </View>
      <Text style={styles.subtitle}>{strings.subtitle}</Text>

      <TextInput
        testID="sms-input"
        value={text}
        onChangeText={setText}
        placeholder={strings.placeholder}
        placeholderTextColor="#52525B"
        selectionColor="#39FF14"
        multiline
        editable={!loading}
        style={styles.input}
      />

      <TouchableOpacity
        testID="sms-parse-btn"
        onPress={() => parse(text)}
        disabled={loading}
        style={[styles.parseBtn, loading && { opacity: 0.6 }]}
        activeOpacity={0.85}
      >
        {loading ? (
          <ActivityIndicator color="#0A0A0A" />
        ) : (
          <>
            <Ionicons name="sparkles" size={16} color="#0A0A0A" />
            <Text style={styles.parseBtnText}>{strings.parseBtn}</Text>
          </>
        )}
      </TouchableOpacity>

      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.toggleLabel}>{strings.simLabel}</Text>
          <Text style={styles.toggleHelp}>{strings.simHelp}</Text>
          {simOn ? (
            <Text style={styles.tickLabel}>
              {lang === "es" ? "Cargos generados: " : "Charges generated: "}
              {tick}
            </Text>
          ) : null}
        </View>
        <Switch
          testID="sms-sim-toggle"
          value={simOn}
          onValueChange={setSimOn}
          trackColor={{ false: "#3F3F46", true: "rgba(57,255,20,0.4)" }}
          thumbColor={simOn ? "#39FF14" : "#71717A"}
        />
      </View>

      <Text style={styles.note}>{strings.note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 28,
    padding: 18,
    borderRadius: 16,
    backgroundColor: "#0F0F13",
    borderWidth: 1,
    borderColor: "#27272A",
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(57,255,20,0.12)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#FFFFFF", fontSize: 15, fontWeight: "700", flex: 1 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: "rgba(57,255,20,0.2)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.55)",
  },
  badgeText: { color: "#39FF14", fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  subtitle: { color: "#A1A1AA", fontSize: 12, lineHeight: 17, marginTop: 8 },
  input: {
    marginTop: 14,
    backgroundColor: "#0A0A0A",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#27272A",
    color: "#FFFFFF",
    fontSize: 13,
    padding: 12,
    minHeight: 70,
    textAlignVertical: "top",
  },
  parseBtn: {
    marginTop: 12,
    backgroundColor: "#39FF14",
    height: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  parseBtnText: { color: "#0A0A0A", fontSize: 14, fontWeight: "700" },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#27272A",
  },
  toggleLabel: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  toggleHelp: { color: "#71717A", fontSize: 12, marginTop: 2, lineHeight: 16 },
  tickLabel: {
    color: "#39FF14",
    fontSize: 11,
    marginTop: 6,
    fontWeight: "600",
  },
  note: {
    color: "#52525B",
    fontSize: 10,
    marginTop: 14,
    fontStyle: "italic",
  },
});

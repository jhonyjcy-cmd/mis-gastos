import { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useI18n, CATEGORY_KEYS } from "@/src/i18n";
import { maskDecimal, unmaskDecimal } from "../src/utils/integerMask";
import { getCurrencySymbol } from "@/src/utils/format";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

// Map any incoming category value (in any of the supported languages) to its
// canonical English key. Falls back to "Others".
const REVERSE_LOOKUP: Record<string, string> = {
  // Spanish
  Comida: "Food",
  Transporte: "Transport",
  Compras: "Shopping",
  Entretenimiento: "Entertainment",
  Servicios: "Services",
  Salud: "Health",
  Educacion: "Education",
  Educación: "Education",
  Hogar: "Home",
  Viajes: "Travel",
  Otros: "Others",
  // French
  Alimentation: "Food",
  Achats: "Shopping",
  Loisirs: "Entertainment",
  Santé: "Health",
  Éducation: "Education",
  Maison: "Home",
  Voyages: "Travel",
  Autres: "Others",
  // German
  Essen: "Food",
  Einkaufen: "Shopping",
  Unterhaltung: "Entertainment",
  Dienstleistungen: "Services",
  Gesundheit: "Health",
  Bildung: "Education",
  Zuhause: "Home",
  Reisen: "Travel",
  Sonstiges: "Others",
  // Portuguese
  Entretenimento: "Entertainment",
  Serviços: "Services",
  Saúde: "Health",
  Educação: "Education",
  Casa: "Home",
  Viagens: "Travel",
  Outros: "Others",
  // Italian
  Cibo: "Food",
  Trasporto: "Transport",
  Intrattenimento: "Entertainment",
  Servizi: "Services",
  Salute: "Health",
  Istruzione: "Education",
  Viaggi: "Travel",
  Altri: "Others",
  // Japanese / Chinese / Korean / Russian
  食事: "Food",
  交通: "Transport",
  買い物: "Shopping",
  娯楽: "Entertainment",
  サービス: "Services",
  健康: "Health",
  教育: "Education",
  家庭: "Home",
  旅行: "Travel",
  その他: "Others",
  餐饮: "Food",
  购物: "Shopping",
  娱乐: "Entertainment",
  服务: "Services",
  家居: "Home",
  其他: "Others",
  식사: "Food",
  교통: "Transport",
  쇼핑: "Shopping",
  엔터테인먼트: "Entertainment",
  서비스: "Services",
  건강: "Health",
  교육: "Education",
  가정: "Home",
  여행: "Travel",
  기타: "Others",
  Еда: "Food",
  Транспорт: "Transport",
  Покупки: "Shopping",
  Развлечения: "Entertainment",
  Услуги: "Services",
  Здоровье: "Health",
  Образование: "Education",
  Дом: "Home",
  Путешествия: "Travel",
  Прочее: "Others",
};

function toCanonicalCategory(value: string | undefined): string {
  if (!value) return "Others";
  if ((CATEGORY_KEYS as readonly string[]).includes(value)) return value;
  return REVERSE_LOOKUP[value] || "Others";
}

export default function EditGasto() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, lang, catLabel, currency } = useI18n();
  const params = useLocalSearchParams<{
    created_at: string;
    comercio?: string;
    monto?: string;
    categoria?: string;
    fecha?: string;
  }>();

  const initialCanonical = useMemo(
    () => toCanonicalCategory(params.categoria),
    [params.categoria]
  );

  const [comercio, setComercio] = useState(params.comercio || "");
  // Apply the same thousands-separator mask we use on the dashboard / settings
  // budget field, so editing always shows "45.000" rather than "45000".
  // Initialise the input from the raw monto coming via the navigation
  // params (set by the dashboard before opening this modal). PRESERVE
  // decimals exactly — the old code did `Math.round(...)` which silently
  // truncated 88.03 down to 88 and then re-saved 88 to Supabase.
  const [monto, setMonto] = useState<string>(() => {
    const n = Number(params.monto);
    if (!Number.isFinite(n) || n <= 0) return "";
    // Re-use the same decimal-aware mask the input uses while typing so
    // the initial value is rendered consistently (e.g. "88,03" / "1.234,56").
    return maskDecimal(n.toFixed(2));
  });
  const [categoria, setCategoria] = useState<string>(initialCanonical);
  const [fecha, setFecha] = useState(params.fecha || "");
  const [saving, setSaving] = useState(false);

  const onChangeMonto = (text: string) => {
    setMonto(maskDecimal(text));
  };

  const save = async () => {
    // parseFloat-equivalent — accepts both "88,03" and "88.03" forms;
    // returns a clean decimal float that we send straight to Supabase.
    const m = unmaskDecimal(monto);
    if (isNaN(m) || m < 0) {
      Alert.alert(t.invalidAmount, t.enterPositive);
      return;
    }
    if (!comercio.trim()) {
      Alert.alert(t.invalidMerchant, t.merchantEmpty);
      return;
    }
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      Alert.alert(t.invalidDate, t.dateFormat);
      return;
    }
    setSaving(true);
    try {
      // Save the localized (display) value so the dashboard shows the user's
      // current language without re-running the AI translation.
      const localizedCategory = catLabel(categoria);
      const r = await fetch(`${BACKEND}/api/gastos/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          created_at: params.created_at,
          monto: m,
          comercio: comercio.trim(),
          categoria: localizedCategory,
          fecha: fecha || undefined,
        }),
      });
      if (!r.ok) throw new Error("save error");
      router.back();
    } catch {
      Alert.alert(t.errorTitle, t.saveError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          testID="close-edit-btn"
          onPress={() => router.back()}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.title}>{t.editGasto}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.label}>{t.merchantLabel}</Text>
        <TextInput
          testID="edit-comercio"
          value={comercio}
          onChangeText={setComercio}
          style={styles.input}
          placeholder={t.merchant}
          placeholderTextColor="#52525B"
          selectionColor="#8B5CF6"
        />

        <Text style={[styles.label, { marginTop: 22 }]}>{t.amountLabel}</Text>
        <View style={styles.amountWrap}>
          <Text style={styles.currency}>{getCurrencySymbol(currency)}</Text>
          <TextInput
            testID="edit-monto"
            value={monto}
            onChangeText={onChangeMonto}
            keyboardType="number-pad"
            style={styles.amountInput}
            placeholder={maskDecimal("45000")}
            placeholderTextColor="#52525B"
            selectionColor="#39FF14"
          />
        </View>

        <Text style={[styles.label, { marginTop: 22 }]}>{t.categoryLabel}</Text>
        <View style={styles.chipWrap}>
          {CATEGORY_KEYS.map((c) => {
            const active = c === categoria;
            return (
              <TouchableOpacity
                key={c}
                testID={`cat-${c}`}
                onPress={() => setCategoria(c)}
                style={[styles.chip, active && styles.chipActive]}
                activeOpacity={0.7}
              >
                <Text
                  style={[styles.chipText, active && styles.chipTextActive]}
                >
                  {catLabel(c)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { marginTop: 22 }]}>{t.dateLabel}</Text>
        <TextInput
          testID="edit-fecha"
          value={fecha}
          onChangeText={setFecha}
          style={styles.input}
          placeholder="2026-02-15"
          placeholderTextColor="#52525B"
          selectionColor="#8B5CF6"
        />

        <TouchableOpacity
          testID="save-edit-btn"
          onPress={save}
          disabled={saving}
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveText}>{t.saveChanges}</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#050505" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1F1F23",
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#FFFFFF", fontSize: 18, fontWeight: "700" },
  content: { padding: 24, paddingBottom: 60 },
  label: {
    color: "#71717A",
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "600",
    marginBottom: 10,
  },
  input: {
    backgroundColor: "#0F0F13",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#27272A",
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: "#FFFFFF",
    fontSize: 16,
  },
  amountWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F0F13",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#27272A",
    paddingHorizontal: 16,
  },
  currency: { color: "#39FF14", fontSize: 22, fontWeight: "700" },
  amountInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "700",
    paddingVertical: 14,
    paddingLeft: 8,
  },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: "#0F0F13",
    borderWidth: 1,
    borderColor: "#27272A",
  },
  chipActive: {
    backgroundColor: "rgba(139,92,246,0.18)",
    borderColor: "#8B5CF6",
  },
  chipText: { color: "#A1A1AA", fontSize: 13, fontWeight: "500" },
  chipTextActive: { color: "#FFFFFF", fontWeight: "600" },
  saveBtn: {
    marginTop: 36,
    backgroundColor: "#8B5CF6",
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  saveText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
});

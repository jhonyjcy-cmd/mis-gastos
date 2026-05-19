import { useState } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
} from "react-native";
import { MaterialIcons, Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "@/src/i18n";
import { useWallets } from "@/src/state/wallets";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

type Props = {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
};

const FALLBACK = {
  es: {
    title: "Registrar por voz o texto",
    hint: "Toca el micrófono del teclado para dictar, o escribe el gasto.",
    placeholder: "Ej: Almuerzo en La Brasa por 45.000 pesos",
    sendBtn: "Registrar gasto",
    samples: [
      "Café en Juan Valdez 8.500",
      "Uber al aeropuerto 28.000",
      "Mercado en Éxito 240.500",
    ],
    samplesTitle: "Ejemplos rápidos:",
    saved: "Gasto registrado",
    saveError: "No se pudo registrar el gasto.",
    empty: "Escribe o dicta tu gasto primero.",
  },
  en: {
    title: "Add by voice or text",
    hint: "Tap the keyboard mic to dictate, or type the expense.",
    placeholder: "E.g. Lunch at Subway for $12.50",
    sendBtn: "Save expense",
    samples: [
      "Coffee at Starbucks 4.50",
      "Uber to airport 28",
      "Groceries at Walmart 87.30",
    ],
    samplesTitle: "Quick samples:",
    saved: "Expense saved",
    saveError: "Could not save the expense.",
    empty: "Type or dictate your expense first.",
  },
  ar: {
    title: "إضافة بالصوت أو النص",
    hint: "اضغط على ميكروفون لوحة المفاتيح للإملاء، أو اكتب المصروف.",
    placeholder: "مثال: غداء في صب واي بـ ٤٥ درهم",
    sendBtn: "حفظ المصروف",
    samples: [
      "قهوة في ستاربكس ١٥",
      "أوبر إلى المطار ٧٥",
      "تسوق في كارفور ٢٤٠",
    ],
    samplesTitle: "أمثلة سريعة:",
    saved: "تم حفظ المصروف",
    saveError: "تعذر حفظ المصروف.",
    empty: "اكتب أو أمل المصروف أولاً.",
  },
};

function tt(lang: string) {
  if (lang === "es") return FALLBACK.es;
  if (lang === "ar") return FALLBACK.ar;
  return FALLBACK.en;
}

export default function VoiceSheet({ visible, onClose, onSaved }: Props) {
  const { lang, t, region, currency } = useI18n();
  const { walletByCurrency, wallets } = useWallets();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const strings = tt(lang);

  const reset = () => {
    setText("");
    setSaving(false);
  };

  const close = () => {
    if (saving) return;
    reset();
    onClose();
  };

  const send = async () => {
    const value = text.trim();
    if (!value) {
      Alert.alert(strings.title, strings.empty);
      return;
    }
    setSaving(true);
    try {
      const targetCcy = (region?.currency || currency || "COP").toUpperCase();
      const wallet =
        walletByCurrency(targetCcy) ||
        wallets.find((w) => w.is_default) ||
        wallets[0];
      const r = await fetch(`${BACKEND}/api/process-text`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: value,
          lang,
          wallet_id: wallet?.id,
          currency: wallet?.currency || targetCcy,
        }),
      });
      if (!r.ok) throw new Error("server");
      reset();
      onClose();
      if (onSaved) onSaved();
    } catch {
      Alert.alert(t.errorTitle, strings.saveError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <Pressable style={styles.backdrop} onPress={close}>
          <Pressable
            onPress={() => {}}
            style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}
          >
            <View style={styles.handle} />

            <View style={styles.iconHero}>
              <MaterialIcons name="mic" size={28} color="#A78BFA" />
            </View>
            <Text style={styles.title}>{strings.title}</Text>
            <Text style={styles.hint}>{strings.hint}</Text>

            <TextInput
              testID="voice-input"
              value={text}
              onChangeText={setText}
              placeholder={strings.placeholder}
              placeholderTextColor="#52525B"
              selectionColor="#8B5CF6"
              style={styles.input}
              multiline
              autoFocus
              numberOfLines={3}
              editable={!saving}
            />

            <Text style={styles.samplesTitle}>{strings.samplesTitle}</Text>
            <View style={styles.samplesWrap}>
              {strings.samples.map((s) => (
                <TouchableOpacity
                  key={s}
                  onPress={() => setText(s)}
                  style={styles.sampleChip}
                  activeOpacity={0.7}
                >
                  <Text style={styles.sampleChipText}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              testID="voice-send"
              onPress={send}
              disabled={saving}
              style={[styles.cta, saving && { opacity: 0.6 }]}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="sparkles" size={16} color="#FFFFFF" />
                  <Text style={styles.ctaText}>{strings.sendBtn}</Text>
                </>
              )}
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#18181B",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderTopColor: "#3F3F46",
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  handle: {
    alignSelf: "center",
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#52525B",
    marginBottom: 16,
  },
  iconHero: {
    alignSelf: "center",
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(139,92,246,0.16)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.55)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
  },
  hint: {
    color: "#A1A1AA",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 6,
    marginBottom: 16,
  },
  input: {
    backgroundColor: "#27272A",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#3F3F46",
    padding: 14,
    color: "#FFFFFF",
    fontSize: 15,
    minHeight: 90,
    textAlignVertical: "top",
  },
  samplesTitle: {
    color: "#71717A",
    fontSize: 11,
    letterSpacing: 1.2,
    fontWeight: "600",
    marginTop: 16,
    marginBottom: 8,
  },
  samplesWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sampleChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "#27272A",
    borderWidth: 1,
    borderColor: "#3F3F46",
  },
  sampleChipText: { color: "#E4E4E7", fontSize: 12 },
  cta: {
    marginTop: 18,
    height: 52,
    borderRadius: 16,
    backgroundColor: "#8B5CF6",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  ctaText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
});

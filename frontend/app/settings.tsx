import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function Settings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [budget, setBudget] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`${BACKEND}/api/budget`);
        const j = await r.json();
        setBudget(String(j.monthly_budget ?? 500));
      } catch {
        setBudget("500");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    const num = parseFloat(budget.replace(",", "."));
    if (isNaN(num) || num < 0) {
      Alert.alert("Valor inválido", "Ingresa un número positivo.");
      return;
    }
    setSaving(true);
    try {
      const r = await fetch(`${BACKEND}/api/budget`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly_budget: num }),
      });
      if (!r.ok) throw new Error("save error");
      router.back();
    } catch {
      Alert.alert("Error", "No se pudo guardar el presupuesto.");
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
          testID="close-settings-btn"
          onPress={() => router.back()}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.title}>Ajustes</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={styles.content}>
        <Text style={styles.label}>PRESUPUESTO MENSUAL</Text>
        <Text style={styles.helper}>
          Define cuánto puedes gastar al mes. La barra de progreso cambiará de
          color al acercarte al límite.
        </Text>

        {loading ? (
          <ActivityIndicator color="#8B5CF6" style={{ marginTop: 24 }} />
        ) : (
          <View style={styles.inputWrap}>
            <Text style={styles.currency}>$</Text>
            <TextInput
              testID="budget-input"
              value={budget}
              onChangeText={setBudget}
              keyboardType="decimal-pad"
              style={styles.input}
              placeholder="500"
              placeholderTextColor="#52525B"
              selectionColor="#8B5CF6"
            />
          </View>
        )}

        <TouchableOpacity
          testID="save-budget-btn"
          onPress={save}
          disabled={saving || loading}
          style={[styles.saveBtn, (saving || loading) && { opacity: 0.6 }]}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveText}>Guardar</Text>
          )}
        </TouchableOpacity>
      </View>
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
  content: { padding: 24 },
  label: {
    color: "#71717A",
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "600",
  },
  helper: {
    color: "#A1A1AA",
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F0F13",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#27272A",
    paddingHorizontal: 20,
    marginTop: 24,
  },
  currency: { color: "#39FF14", fontSize: 28, fontWeight: "700" },
  input: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 32,
    fontWeight: "700",
    paddingVertical: 20,
    paddingLeft: 8,
  },
  saveBtn: {
    marginTop: 32,
    backgroundColor: "#8B5CF6",
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#8B5CF6",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 8,
  },
  saveText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
});

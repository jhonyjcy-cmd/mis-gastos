// =========================================================================
// Settings screen (Monthly budget, CSV export, Wallets manager, FX rates).
// Build tag: 2026-05-23T18:10Z — touched to bust the Metro web bundle
// cache after the budget-input fluid-width + textAlign:"center" patch.
// Safe to remove at any time; this comment carries no runtime meaning.
// =========================================================================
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
  ScrollView,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useI18n } from "@/src/i18n";
import { exportExpensesCsv } from "@/src/utils/export";
import { useBudget } from "@/src/state/budget";
import SmsBetaSection from "@/src/components/SmsBetaSection";
import ExchangeRatesSection from "@/src/components/ExchangeRatesSection";
import { DangerZoneSection } from "@/src/components/DangerZoneSection";
import WalletsManageSection from "@/src/components/WalletsManageSection";
import { useFeatureFlag } from "@/src/state/remoteConfig";
import { maskInteger, unmaskInteger } from "../src/utils/integerMask";
import { getCurrencySymbol } from "@/src/utils/format";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function Settings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, lang, currency } = useI18n();
  const { budget: currentBudget, saveBudget } = useBudget();
  // Remote-controlled visibility of the experimental SMS parser. Default
  // is `true` (keep it visible) so an empty Remote Config never hides
  // a feature the user expects to be there.
  const smsParserEnabled = useFeatureFlag("sms_parser_enabled");
  const [budget, setBudget] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Hydrate the text field from the global context as a clean masked integer
  // (e.g. 47000 → "47.000"). Decimals are intentionally dropped here — the
  // monthly budget is always stored and displayed as a whole number.
  useEffect(() => {
    const intVal = Math.round(Number(currentBudget) || 0);
    setBudget(maskInteger(String(intVal)));
    setLoading(false);
  }, [currentBudget]);

  const onChangeBudget = (text: string) => {
    setBudget(maskInteger(text));
  };

  const save = async () => {
    const num = unmaskInteger(budget);
    if (isNaN(num) || num < 0) {
      Alert.alert(t.invalidValue, t.enterPositive);
      return;
    }
    setSaving(true);
    const ok = await saveBudget(num);
    setSaving(false);
    if (!ok) {
      Alert.alert(t.errorTitle, t.saveError);
      return;
    }
    router.back();
  };

  const onExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const r = await fetch(`${BACKEND}/api/gastos`);
      const j = await r.json();
      const rows = (j?.gastos || []) as Array<{
        fecha: string;
        comercio: string;
        categoria: string;
        monto: number;
        created_at?: string;
      }>;
      if (!rows.length) {
        Alert.alert(t.exportCsv, t.noDataToExport);
        return;
      }
      // Inject the user's active currency symbol into every row so the
      // "Moneda" column is filled regardless of the merchant's local format.
      const moneda = currency;
      const enriched = rows.map((g) => ({ ...g, moneda }));
      await exportExpensesCsv(enriched);
    } catch (e) {
      console.log("export error", e);
      Alert.alert(t.errorTitle, t.exportError);
    } finally {
      setExporting(false);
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
        <Text style={styles.title}>{t.settingsTitle}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.label}>{t.monthlyBudget}</Text>
        <Text style={styles.helper}>{t.budgetHelper}</Text>

        {loading ? (
          <ActivityIndicator color="#8B5CF6" style={{ marginTop: 24 }} />
        ) : (
          <View style={styles.inputWrap}>
            <Text style={styles.currency} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{getCurrencySymbol(currency)}</Text>
            <TextInput
              testID="budget-input"
              value={budget}
              onChangeText={onChangeBudget}
              keyboardType="number-pad"
              style={styles.input}
              placeholder={maskInteger("500")}
              placeholderTextColor="#52525B"
              selectionColor="#8B5CF6"
              // Shrink the font automatically so 13-character values like
              // "2.000.000.000" still fit inside the card on a 360 px
              // wide phone. iOS / RN-Web honour this prop; Android falls
              // back to flexShrink-driven horizontal scroll (still no
              // truncation, just a longer visible line).
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.5}
              scrollEnabled={false}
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
            <Text style={styles.saveText}>{t.save}</Text>
          )}
        </TouchableOpacity>

        <View style={styles.separator} />

        <TouchableOpacity
          testID="export-csv-btn"
          onPress={onExport}
          disabled={exporting}
          style={[styles.exportBtn, exporting && { opacity: 0.6 }]}
          activeOpacity={0.8}
        >
          <View style={styles.exportIcon}>
            {exporting ? (
              <ActivityIndicator color="#39FF14" />
            ) : (
              <Ionicons name="share-outline" size={22} color="#39FF14" />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.exportTitle}>{t.exportTitle}</Text>
            <Text style={styles.exportSub}>{t.exportSubtitle}</Text>
            <Text style={styles.exportHint}>{t.exportHint}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#52525B" />
        </TouchableOpacity>

        <WalletsManageSection />

        <ExchangeRatesSection />

        {/* `sms_parser_enabled` remote flag — hides this BETA module
            on demand without shipping a new build. */}
        {smsParserEnabled ? <SmsBetaSection /> : null}

        {/* Apple App Review 5.1.1(v): user must be able to delete the
            account and all associated data from inside the app. */}
        <DangerZoneSection />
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
  content: {
    // Slim 15 px gutters (was 24) so the black card stretches almost
    // edge-to-edge and gains ~18 px of internal horizontal room \u2014
    // enough to host even longer values like "2.000.000.000,00".
    paddingHorizontal: 15,
    paddingTop: 24,
    paddingBottom: 60,
  },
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
    paddingHorizontal: 16,
    marginTop: 24,
    // Flexible width: stretch the card to whatever room the parent
    // ScrollView offers, regardless of the device's physical width.
    // alignSelf:"stretch" guarantees it grows ON THE CROSS AXIS
    // (which for a column ScrollView is the horizontal axis), and
    // width:"100%" is belt-and-suspenders for RN-Web where flex
    // children sometimes stay content-sized without it.
    width: "100%",
    alignSelf: "stretch",
    // Hard guarantee: nothing inside this row can paint outside the
    // black card, regardless of how many zeros the user types.
    flexShrink: 1,
    overflow: "hidden",
  },
  currency: {
    // Fixed small size \u2014 RN-Web ignores adjustsFontSizeToFit on
    // TextInput, so we DON'T rely on auto-shrink. Instead we pick a
    // size that mathematically fits "$ 2.000.000.000,00" inside a
    // 360 px-wide phone with all paddings accounted for.
    color: "#39FF14",
    fontSize: 20,
    fontWeight: "700",
    flexShrink: 0,
    marginRight: 6,
  },
  input: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    // Explicit 100 % width \u2014 the field claims every horizontal pixel
    // the row makes available (after the "$" symbol) instead of sizing
    // itself to its content. Belt-and-suspenders alongside flex:1 for
    // RN-Web parity.
    width: "100%",
    color: "#FFFFFF",
    // 20 px (was 32) keeps the longest realistic figure
    // "2.000.000.000,00" (16 chars) safely inside the box on a
    // 360 px-wide phone with the symbol + paddings counted in.
    fontSize: 20,
    fontWeight: "700",
    paddingVertical: 20,
    // Number centers itself within its own column \u2014 no left padding,
    // no right margin, so the digits sit visually balanced in the
    // remaining row space.
    textAlign: "center",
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
  separator: {
    height: 1,
    backgroundColor: "#1F1F23",
    marginVertical: 32,
  },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F0F13",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 16,
    gap: 14,
  },
  exportIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(57,255,20,0.12)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  exportTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  exportSub: { color: "#A1A1AA", fontSize: 12, marginTop: 4, lineHeight: 17 },
  exportHint: {
    color: "#39FF14",
    fontSize: 11,
    marginTop: 6,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
});

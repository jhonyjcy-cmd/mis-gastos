import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { useI18n, LANG_LABEL } from "@/src/i18n";
import { formatMoney, formatMoneyNative, formatDate } from "@/src/utils/format";
import LanguagePicker from "@/src/components/LanguagePicker";
import FlagIcon from "@/src/components/FlagIcon";
import MonthSelector from "@/src/components/MonthSelector";
import CategoryDonut from "@/src/components/CategoryDonut";
import AddReceiptSheet from "@/src/components/AddReceiptSheet";
import CastSheet from "@/src/components/CastSheet";
import VoiceSheet from "@/src/components/VoiceSheet";
import AdviceCard from "@/src/components/AdviceCard";
import { useBudget } from "@/src/state/budget";
import { useWallets } from "@/src/state/wallets";
import { useRemoteConfig, useFeatureFlag } from "@/src/state/remoteConfig";
import WalletCarousel from "@/src/components/WalletCarousel";
import PremiumBanner from "@/src/components/PremiumBanner";
import { COP_PER_UNIT } from "@/src/utils/currency";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;

type Gasto = {
  id?: number | string;
  created_at?: string;
  monto: number;
  comercio: string;
  categoria: string;
  fecha: string;
  /** Snapshot of the wallet currency this expense belongs to. Added on
   *  the server side via the `gasto_meta` join, with a default of "COP"
   *  for legacy rows. */
  currency?: string;
  wallet_id?: string;
};

type Summary = {
  spent: number;
  monthly_budget: number;
  percentage: number;
  month: string;
};

// Icons keyed by the canonical English category key. We also accept the
// pre-existing Spanish DB rows so older data renders the right icon.
const CATEGORY_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Food: "fast-food-outline",
  Transport: "car-outline",
  Shopping: "bag-handle-outline",
  Entertainment: "game-controller-outline",
  Services: "construct-outline",
  Health: "medkit-outline",
  Education: "school-outline",
  Home: "home-outline",
  Travel: "airplane-outline",
  Others: "ellipsis-horizontal-circle-outline",
  // legacy spanish keys
  Comida: "fast-food-outline",
  Transporte: "car-outline",
  Compras: "bag-handle-outline",
  Entretenimiento: "game-controller-outline",
  Servicios: "construct-outline",
  Salud: "medkit-outline",
  Educacion: "school-outline",
  Hogar: "home-outline",
  Viajes: "airplane-outline",
  Otros: "ellipsis-horizontal-circle-outline",
};

function progressColors(pct: number): [string, string] {
  if (pct < 60) return ["#39FF14", "#22C55E"];
  if (pct < 85) return ["#EAB308", "#F59E0B"];
  return ["#EF4444", "#DC2626"];
}

export default function Dashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, lang, catLabel, currency, locale, region } = useI18n();
  const { budget: monthlyBudget, refresh: refreshBudget } = useBudget();
  const {
    wallets,
    walletByCurrency,
    createWallet,
    refresh: refreshWallets,
    mode: walletMode,
    setMode: setWalletMode,
  } = useWallets();

  // ── Remote-config-driven feature flags ───────────────────────────
  // Each consumer reads from Firebase Remote Config (with bundled
  // defaults), so ops can flip these in real time without a release.
  const showAdviceCard = useFeatureFlag("show_advice_card");
  const consolidatedDefault = useFeatureFlag("consolidated_view_default");
  const voiceEnabled = useFeatureFlag("voice_dictate_enabled");
  // One-shot effect: apply the "default to consolidated view" experiment
  // bucket the very first time the flag is true AND the user hasn't
  // manually picked a mode yet. We track this with a sessionRef so a
  // user who flips back to "Separated" doesn't have it re-flipped on
  // every Remote Config refresh.
  const consolidatedAppliedRef = useRef(false);
  useEffect(() => {
    if (consolidatedAppliedRef.current) return;
    if (consolidatedDefault && walletMode !== "consolidated") {
      setWalletMode("consolidated");
    }
    consolidatedAppliedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consolidatedDefault]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [castOpen, setCastOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // YYYY-MM string or "all". Defaults to current month.
  const [monthFilter, setMonthFilter] = useState<string>(() => {
    const d = new Date();
    const m = d.getMonth() + 1;
    return `${d.getFullYear()}-${m < 10 ? `0${m}` : m}`;
  });

  const fetchAll = useCallback(async () => {
    try {
      const [sRes, gRes] = await Promise.all([
        fetch(`${BACKEND}/api/summary`),
        fetch(`${BACKEND}/api/gastos`),
      ]);
      const s = await sRes.json();
      const g = await gRes.json();
      setSummary(s);
      setGastos(g.gastos || []);
    } catch (e) {
      console.log("fetch error", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // Pull the latest budget from the global context (it persists locally and
    // re-syncs from backend), so a budget change in Settings is reflected here
    // the instant the dashboard regains focus.
    refreshBudget();
    refreshWallets();
  }, [refreshBudget, refreshWallets]);

  useFocusEffect(
    useCallback(() => {
      fetchAll();
    }, [fetchAll])
  );

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const onDelete = async (item: Gasto) => {
    // Use the primary-key `id` for the DELETE; fall back to created_at only
    // for legacy rows that don't carry an id (older API response shape).
    const idKey = item.id ?? null;
    if (idKey == null && !item.created_at) return;
    const prev = gastos;
    // Optimistic UI update — the row disappears instantly and the budget
    // total above recalculates because it derives from `gastos`.
    setGastos((g) =>
      g.filter((x) =>
        idKey != null ? x.id !== idKey : x.created_at !== item.created_at
      )
    );
    try {
      const body: Record<string, unknown> =
        idKey != null ? { id: idKey } : { created_at: item.created_at };
      const r = await fetch(`${BACKEND}/api/gastos/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error("delete failed");
      // Sync the source of truth, but don't block the optimistic UI.
      fetchAll();
    } catch {
      setGastos(prev);
      Alert.alert(t.errorTitle, t.deleteError);
    }
  };

  const confirmDelete = (item: Gasto) => {
    Alert.alert(
      t.deleteGasto,
      t.confirmDelete(item.comercio, item.monto, lang),
      [
        { text: t.cancel, style: "cancel" },
        {
          text: t.delete,
          style: "destructive",
          onPress: () => onDelete(item),
        },
      ]
    );
  };

  const onEdit = (item: Gasto) => {
    if (!item.created_at) return;
    router.push({
      pathname: "/edit",
      params: {
        created_at: item.created_at,
        comercio: item.comercio,
        monto: String(item.monto),
        categoria: item.categoria,
        fecha: item.fecha,
      },
    });
  };

  const launchGallery = async () => {
    // eslint-disable-next-line no-console
    console.log("[launchGallery] tap received");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    // eslint-disable-next-line no-console
    console.log("[launchGallery] permission granted=", perm.granted);
    if (!perm.granted) {
      Alert.alert(t.permRequired, t.permGalleryMsg, [
        { text: t.cancel, style: "cancel" },
      ]);
      return;
    }
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        // We still ask for base64 here as a safe FALLBACK in case
        // expo-image-manipulator can't read the chosen URI on a particular
        // platform. The manipulator path (preferred) gives us a smaller
        // payload; the asset.base64 path keeps the app working anyway.
        base64: true,
        quality: 0.5,
      });
      // eslint-disable-next-line no-console
      console.log("[launchGallery] result canceled=", res?.canceled);
      await handlePickerResult(res);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.log("[launchGallery] error", e);
      Alert.alert(t.errorTitle, t.couldNotReadImage);
    }
  };

  const launchCamera = async () => {
    // eslint-disable-next-line no-console
    console.log("[launchCamera] tap received");
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    // eslint-disable-next-line no-console
    console.log("[launchCamera] permission granted=", perm.granted);
    if (!perm.granted) {
      Alert.alert(t.permRequired, t.permCameraMsg, [
        { text: t.cancel, style: "cancel" },
      ]);
      return;
    }
    try {
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        base64: true,
        quality: 0.5,
      });
      // eslint-disable-next-line no-console
      console.log("[launchCamera] result canceled=", res?.canceled);
      await handlePickerResult(res);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.log("[launchCamera] error", e);
      Alert.alert(t.errorTitle, t.couldNotReadImage);
    }
  };

  // Compress + resize before uploading so the receipt is sent ultra-fast and
  // never bounces the backend body-size limit. We cap the width at 1200 px
  // (height auto), JPEG @ 50 % quality. expo-image-manipulator returns the
  // base64 string for us — no native FileSystem read needed.
  const compressAsset = async (
    uri: string
  ): Promise<string | null> => {
    try {
      const result = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 1200 } }],
        {
          compress: 0.5,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        }
      );
      return result.base64 ?? null;
    } catch (e) {
      console.log("compressAsset error", e);
      return null;
    }
  };

  const handlePickerResult = async (
    res: ImagePicker.ImagePickerResult | undefined
  ) => {
    if (!res || res.canceled) return;
    const asset = res.assets?.[0];
    if (!asset?.uri && !asset?.base64) {
      Alert.alert(t.errorTitle, t.couldNotReadImage);
      return;
    }
    // PREFER manipulator (smaller upload). Fall back to the picker's own
    // base64 if the manipulator step fails for any reason — guarantees the
    // (+) flow always reaches /api/process-receipt with a valid payload.
    let b64: string | null = null;
    if (asset?.uri) {
      b64 = await compressAsset(asset.uri);
    }
    if (!b64 && asset?.base64) {
      b64 = asset.base64;
    }
    if (!b64) {
      Alert.alert(t.errorTitle, t.couldNotReadImage);
      return;
    }
    router.push({
      pathname: "/processing",
      params: { image: b64 },
    });
  };

  const onPickImage = () => {
    // Open our custom dark-themed bottom sheet instead of Alert.alert so
    // the labels remain readable on every Android/iOS theme combination.
    setSheetOpen(true);
  };

  // Real-time spent total computed locally from the visible list so the UI
  // updates instantly on add/edit/delete without waiting for /api/summary.
  const filteredGastos = useMemo(() => {
    if (monthFilter === "all") return gastos;
    return gastos.filter((g) => (g.fecha || "").startsWith(monthFilter));
  }, [gastos, monthFilter]);

  const spent = useMemo(
    () =>
      filteredGastos.reduce((acc, g) => acc + (Number(g.monto) || 0), 0),
    [filteredGastos]
  );

  // Per-wallet spend in the CURRENT visible month — feeds the carousel
  // so each wallet shows its own progress bar without mixing currencies.
  const spentByWallet = useMemo(() => {
    const map: Record<string, number> = {};
    for (const g of filteredGastos) {
      const wid = g.wallet_id;
      if (!wid) continue;
      map[wid] = (map[wid] || 0) + (Number(g.monto) || 0);
    }
    return map;
  }, [filteredGastos]);

  // Auto-create a wallet for the active region's currency the first time
  // the user lands in it. Idempotent — bails if the wallet already
  // exists, and only fires once per render cycle.
  useEffect(() => {
    if (!wallets.length) return;
    const target = (region?.currency || "").toUpperCase();
    if (!target) return;
    if (walletByCurrency(target)) return;
    const name = `Mi Cartera ${target}`;
    createWallet(name, target);
  }, [wallets, region?.currency, walletByCurrency, createWallet]);
  const pct =
    monthlyBudget > 0 ? Math.min((spent / monthlyBudget) * 100, 100) : 0;
  // pct / progressColors are retained because AdviceCard's refreshKey
  // and the future-rolled budget header may consume them; eslint will
  // flag them as unused but the dashboard layout depends on the value.
  void pct;
  void progressColors;
  const langFlag = LANG_LABEL[lang]?.flag ?? "🌐";

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <View style={styles.headerTextCol}>
          <Text style={styles.greeting} numberOfLines={1}>
            {t.greeting} 👋
          </Text>
          {/* Title strategy:
              - Try to fit on ONE line, shrinking the font via
                `adjustsFontSizeToFit` (native) down to ~70 % of the
                base size. The prop is silently ignored on RN-Web but
                doesn't hurt — web already has wider canvas.
              - Allow up to TWO lines on web / very narrow screens so
                long localised titles like "Meine Ausgaben" or
                "Мои Расходы" never display as "Mis ..." with an
                ellipsis. The native fixed `lineHeight` keeps the
                wrapped layout tight under the greeting. */}
          <Text
            style={styles.title}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            ellipsizeMode="tail"
          >
            {t.appTitle}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            testID="lang-toggle-btn"
            onPress={() => setLangOpen(true)}
            style={styles.langBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {/* Flag-only button (no language code text) so the title gets
                ~30 px of extra space and "Mis Gastos" / "Meine Ausgaben"
                / "Мои Расходы" never overflow on narrow phones. The
                language is still obvious from the visible flag itself. */}
            <FlagIcon code={region.flagCode} size={24} />
          </TouchableOpacity>
          <TouchableOpacity
            testID="open-settings-btn"
            onPress={() => router.push("/settings")}
            style={styles.settingsBtn}
            activeOpacity={0.7}
          >
            <Ionicons name="settings-outline" size={20} color="#A1A1AA" />
          </TouchableOpacity>
          <TouchableOpacity
            testID="open-cast-btn"
            onPress={() => setCastOpen(true)}
            style={styles.castBtn}
            activeOpacity={0.7}
          >
            <MaterialIcons name="cast" size={20} color="#39FF14" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Remote-controlled premium banner. Hidden by default; ops flip
          `premium_banner.enabled` in Firebase Remote Config to push a
          live campaign on every device within ~15 min. */}
      <PremiumBanner />

      <WalletCarousel spentByWallet={spentByWallet} />

      <Text style={styles.sectionTitle}>{t.recentTitle}</Text>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#8B5CF6" />
        </View>
      ) : (
        <FlatList
          testID="gastos-list"
          data={filteredGastos}
          ListHeaderComponent={
            <>
              {/* `show_advice_card` remote flag — lets us A/B the AI
                  advice without shipping a new build. */}
              {showAdviceCard ? (
                <AdviceCard refreshKey={`${spent}-${gastos.length}`} />
              ) : null}
              <MonthSelector
                value={monthFilter}
                onChange={setMonthFilter}
                lang={lang}
                locale={locale}
                allLabel={t.allMonths}
              />
              <CategoryDonut
                data={filteredGastos}
                title={t.byCategory}
              />
            </>
          }
          keyExtractor={(item, idx) =>
            String(item.created_at ?? item.id ?? idx)
          }
          contentContainerStyle={{ paddingBottom: 140 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchAll();
              }}
              tintColor="#8B5CF6"
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={48} color="#3F3F46" />
              <Text style={styles.emptyText}>{t.emptyList}</Text>
            </View>
          }
          renderItem={({ item }) => {
            const itemCcy = (item.currency || "COP").toUpperCase();
            // Cross-currency equivalent (shown only when the user is in
            // "Consolidated" mode AND the wallet currency differs from the
            // display currency — otherwise it would be visual noise).
            const showEquivalent =
              walletMode === "consolidated" && itemCcy !== currency;
            let equiv = 0;
            if (showEquivalent) {
              const rFrom = COP_PER_UNIT[itemCcy] ?? 1;
              const rTo = COP_PER_UNIT[currency] ?? 1;
              equiv = (Number(item.monto) || 0) * rFrom / rTo;
            }
            return (
              <TouchableOpacity
                testID={`gasto-${item.created_at}`}
                activeOpacity={0.7}
                onPress={() => onEdit(item)}
                onLongPress={() => confirmDelete(item)}
                delayLongPress={350}
                style={styles.gastoItem}
              >
                <View style={styles.gastoIcon}>
                  <Ionicons
                    name={
                      CATEGORY_ICONS[item.categoria] || "pricetag-outline"
                    }
                    size={22}
                    color="#8B5CF6"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gastoComercio} numberOfLines={1}>
                    {item.comercio}
                  </Text>
                  <Text style={styles.gastoMeta}>
                    {catLabel(item.categoria)} · {formatDate(item.fecha, locale)}
                    {itemCcy !== "COP" || walletMode === "consolidated"
                      ? ` · ${itemCcy}`
                      : ""}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={styles.gastoAmount} numberOfLines={1}>
                    {formatMoneyNative(item.monto, lang, itemCcy)}
                  </Text>
                  {showEquivalent ? (
                    <Text style={styles.gastoEquiv} numberOfLines={1}>
                      ≈ {formatMoneyNative(equiv, lang, currency)}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  testID={`delete-${item.created_at}`}
                  onPress={() => confirmDelete(item)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.deleteBtn}
                >
                  <Ionicons name="trash-outline" size={18} color="#EF4444" />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* `voice_dictate_enabled` remote flag — hides the mic FAB when
          the voice flow is paused (e.g. while we ship a fix). */}
      {voiceEnabled ? (
        <TouchableOpacity
          testID="fab-voice"
          onPress={() => setVoiceOpen(true)}
          activeOpacity={0.85}
          style={[styles.fabMic, { bottom: insets.bottom + 30 }]}
        >
          <View style={styles.fabMicInner}>
            <MaterialIcons name="mic" size={26} color="#A78BFA" />
          </View>
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        testID="fab-add-receipt"
        onPress={onPickImage}
        activeOpacity={0.85}
        style={[styles.fab, { bottom: insets.bottom + 24 }]}
      >
        <LinearGradient
          colors={["#A78BFA", "#8B5CF6"]}
          style={styles.fabInner}
        >
          <Ionicons name="add" size={32} color="#fff" />
        </LinearGradient>
      </TouchableOpacity>

      <LanguagePicker visible={langOpen} onClose={() => setLangOpen(false)} />

      <AddReceiptSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onTakePhoto={launchCamera}
        onPickFromGallery={launchGallery}
      />

      <VoiceSheet
        visible={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onSaved={fetchAll}
      />

      <CastSheet visible={castOpen} onClose={() => setCastOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#050505", paddingHorizontal: 20 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 24,
  },
  greeting: { color: "#71717A", fontSize: 13, letterSpacing: 0.5 },
  title: {
    color: "#FFFFFF",
    fontSize: 20,
    lineHeight: 24,
    fontWeight: "700",
    marginTop: 2,
  },
  headerTextCol: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    marginRight: 6,
  },
  settingsBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#0F0F13",
    borderWidth: 1,
    borderColor: "#27272A",
    alignItems: "center",
    justifyContent: "center",
  },
  castBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(57,255,20,0.10)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerActions: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    flexShrink: 0,
  },
  langBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(139,92,246,0.12)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.45)",
    overflow: "hidden",
  },
  langFlag: { fontSize: 18 },
  langText: {
    color: "#A78BFA",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  budgetCard: {
    backgroundColor: "#0F0F13",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 22,
    marginBottom: 28,
  },
  budgetLabel: {
    color: "#71717A",
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "600",
  },
  budgetRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginTop: 10,
  },
  budgetSpent: {
    color: "#39FF14",
    fontSize: 36,
    fontWeight: "700",
    letterSpacing: -1,
    flexShrink: 1,
  },
  budgetLimit: {
    color: "#52525B",
    fontSize: 16,
    marginLeft: 8,
    marginBottom: 6,
    flexShrink: 1,
  },
  progressTrack: {
    height: 8,
    backgroundColor: "#27272A",
    borderRadius: 4,
    overflow: "hidden",
    marginTop: 18,
  },
  progressFill: { height: "100%", borderRadius: 4 },
  budgetFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
  },
  pctText: { fontSize: 13, fontWeight: "700" },
  remainingText: { color: "#A1A1AA", fontSize: 13 },
  sectionTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 12,
  },
  gastoItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(39,39,42,0.5)",
  },
  gastoIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(139,92,246,0.15)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
  },
  gastoComercio: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  gastoMeta: { color: "#71717A", fontSize: 12, marginTop: 3 },
  gastoAmount: { color: "#39FF14", fontSize: 16, fontWeight: "700" },
  gastoEquiv: { color: "#71717A", fontSize: 11, marginTop: 2 },
  deleteBtn: {
    marginLeft: 12,
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", justifyContent: "center", paddingVertical: 60 },
  emptyText: {
    color: "#71717A",
    fontSize: 14,
    textAlign: "center",
    marginTop: 14,
    paddingHorizontal: 30,
  },
  fab: {
    position: "absolute",
    right: 24,
    width: 64,
    height: 64,
    borderRadius: 32,
    shadowColor: "#8B5CF6",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.6,
    shadowRadius: 16,
    elevation: 12,
  },
  fabInner: {
    flex: 1,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  fabMic: {
    position: "absolute",
    right: 96,
    width: 52,
    height: 52,
    borderRadius: 26,
    elevation: 8,
  },
  fabMicInner: {
    flex: 1,
    borderRadius: 26,
    backgroundColor: "#0F0F13",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
});

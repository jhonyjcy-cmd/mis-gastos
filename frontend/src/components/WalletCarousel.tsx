/**
 * WalletCarousel — the headline visual replacing the single "Monthly Budget"
 * card on the Dashboard. Two visual states wired to the global view-mode
 * toggle:
 *
 *   1. SEPARATED (default): a horizontal paging FlatList where each page
 *      is a full-width "wallet card" rendering one currency in isolation.
 *      Dots underneath let the user know which page they're on. We
 *      deliberately do NOT mix currencies inside a card.
 *
 *   2. CONSOLIDATED: a single hero card that sums every wallet's monthly
 *      spend, converting each wallet's native currency to the user's
 *      display currency via the live FX table (`COP_PER_UNIT`). The
 *      conversion happens in real time on render, so updating the FX
 *      cache (Settings → Refresh now) propagates instantly here.
 *
 * The toggle itself is rendered as the card's top-right pill so the user
 * always knows where to flip the view from.
 */
import { useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Dimensions,
  ScrollView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useI18n } from "@/src/i18n";
import { useWallets, type Wallet } from "@/src/state/wallets";
import { useBudget } from "@/src/state/budget";
import { COP_PER_UNIT, symbolForCcy } from "@/src/utils/currency";

/** Format an amount that is ALREADY expressed in `ccy` (no COP-base
 *  conversion). Use this for per-wallet values stored natively.
 *
 *  Precision policy:
 *    • JPY / KRW → 0 decimals (cultural-correct: "¥948" not "¥948.00")
 *    • Every other currency → 2 decimals so $88.03 USD is never silently
 *      truncated to $88 anywhere in the UI.
 */
const NO_DECIMAL_CCY = new Set(["JPY", "KRW"]);

function formatNative(value: number, lang: string, ccy: string): string {
  const locale = ((): string => {
    const map: Record<string, string> = {
      es: "es-ES",
      en: "en-US",
      fr: "fr-FR",
      de: "de-DE",
      pt: "pt-BR",
      it: "it-IT",
      ja: "ja-JP",
      zh: "zh-CN",
      ko: "ko-KR",
      ru: "ru-RU",
      ar: "ar-SA",
    };
    return map[lang] || "en-US";
  })();
  const digits = NO_DECIMAL_CCY.has(ccy) ? 0 : 2;
  let body: string;
  try {
    body = new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    body = value.toFixed(digits);
  }
  const symbol = symbolForCcy(ccy).trim();
  return ccy === "EUR" ? `${body} ${symbol}` : `${symbol}${body}`;
}

type Strings = {
  separated: string;
  consolidated: string;
  totalAcross: (n: number, ccy: string) => string;
  spent: string;
  budget: string;
  remaining: string;
  noWallets: string;
};

function pickStrings(lang: string): Strings {
  switch (lang) {
    case "es":
      return {
        separated: "Separadas",
        consolidated: "Consolidado",
        totalAcross: (n, c) => `Total en ${n} billeteras (${c})`,
        spent: "Gastado",
        budget: "Presupuesto",
        remaining: "Restante",
        noWallets: "Crea tu primera billetera para empezar.",
      };
    case "fr":
      return {
        separated: "Séparées",
        consolidated: "Consolidé",
        totalAcross: (n, c) => `Total sur ${n} portefeuilles (${c})`,
        spent: "Dépensé",
        budget: "Budget",
        remaining: "Restant",
        noWallets: "Créez votre premier portefeuille.",
      };
    case "de":
      return {
        separated: "Getrennt",
        consolidated: "Konsolidiert",
        totalAcross: (n, c) => `Summe aus ${n} Wallets (${c})`,
        spent: "Ausgegeben",
        budget: "Budget",
        remaining: "Verbleibend",
        noWallets: "Erstelle dein erstes Wallet.",
      };
    case "pt":
      return {
        separated: "Separadas",
        consolidated: "Consolidado",
        totalAcross: (n, c) => `Total em ${n} carteiras (${c})`,
        spent: "Gasto",
        budget: "Orçamento",
        remaining: "Restante",
        noWallets: "Crie sua primeira carteira.",
      };
    case "it":
      return {
        separated: "Separate",
        consolidated: "Consolidato",
        totalAcross: (n, c) => `Totale su ${n} portafogli (${c})`,
        spent: "Speso",
        budget: "Budget",
        remaining: "Rimanente",
        noWallets: "Crea il tuo primo portafoglio.",
      };
    case "ru":
      return {
        separated: "Раздельно",
        consolidated: "Сводно",
        totalAcross: (n, c) => `Всего по ${n} кошелькам (${c})`,
        spent: "Потрачено",
        budget: "Бюджет",
        remaining: "Осталось",
        noWallets: "Создайте первый кошелёк.",
      };
    case "ja":
      return {
        separated: "個別",
        consolidated: "合算",
        totalAcross: (n, c) => `${n} 個のウォレット合計 (${c})`,
        spent: "支出",
        budget: "予算",
        remaining: "残高",
        noWallets: "ウォレットを作成してください。",
      };
    case "zh":
      return {
        separated: "分开",
        consolidated: "合并",
        totalAcross: (n, c) => `${n} 个钱包总计 (${c})`,
        spent: "已花",
        budget: "预算",
        remaining: "剩余",
        noWallets: "请先创建一个钱包。",
      };
    case "ko":
      return {
        separated: "개별",
        consolidated: "통합",
        totalAcross: (n, c) => `${n}개 지갑 합계 (${c})`,
        spent: "사용",
        budget: "예산",
        remaining: "잔여",
        noWallets: "첫 지갑을 만들어 주세요.",
      };
    case "ar":
      return {
        separated: "منفصلة",
        consolidated: "موحَّد",
        totalAcross: (n, c) => `الإجمالي عبر ${n} محافظ (${c})`,
        spent: "المُنفق",
        budget: "الميزانية",
        remaining: "المتبقي",
        noWallets: "أنشئ محفظتك الأولى.",
      };
    default:
      return {
        separated: "Separated",
        consolidated: "Consolidated",
        totalAcross: (n, c) => `Total across ${n} wallets (${c})`,
        spent: "Spent",
        budget: "Budget",
        remaining: "Remaining",
        noWallets: "Create your first wallet to start.",
      };
  }
}

function progressColors(pct: number): [string, string] {
  if (pct < 60) return ["#39FF14", "#22C55E"];
  if (pct < 85) return ["#EAB308", "#F59E0B"];
  return ["#EF4444", "#DC2626"];
}

/** Convert an amount from a source currency to the display currency,
 *  using our base-COP rate table. Returns the raw amount when the table
 *  doesn't know either currency (safe fallback). */
function convert(amount: number, from: string, to: string): number {
  const F = (from || "").toUpperCase();
  const T = (to || "").toUpperCase();
  if (F === T) return amount;
  const rFrom = COP_PER_UNIT[F];
  const rTo = COP_PER_UNIT[T];
  if (!rFrom || !rTo) return amount;
  // amount_from * (COP per from) = amount_in_COP
  // amount_in_COP / (COP per to) = amount_to
  return (amount * rFrom) / rTo;
}

interface Props {
  /** Per-wallet monthly spend computed locally so the UI updates on
   *  optimistic add/delete without waiting for /api/wallets. */
  spentByWallet: Record<string, number>;
}

export default function WalletCarousel({ spentByWallet }: Props) {
  const { lang, currency: displayCcy } = useI18n();
  const s = pickStrings(lang);
  const { wallets, activeId, setActiveId, mode, setMode } = useWallets();
  const { budget: monthlyBudget } = useBudget();

  const screenW = Dimensions.get("window").width;
  const cardW = screenW - 40; // dashboard's 20px horizontal padding on each side
  const listRef = useRef<FlatList<Wallet>>(null);
  const [pageIndex, setPageIndex] = useState(0);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / cardW);
    if (idx !== pageIndex) setPageIndex(idx);
    // Keep activeId in sync so other UI bits (add-expense default, edit
    // screen, etc.) pick up the wallet the user is currently looking at.
    const w = wallets[idx];
    if (w && w.id !== activeId) setActiveId(w.id);
  };

  // Consolidated totals: sum every wallet's spent (in its own currency),
  // each converted to the user's display currency in real time.
  const consolidated = useMemo(() => {
    let spent = 0;
    for (const w of wallets) {
      const v = spentByWallet[w.id] ?? (w.spent_month ?? 0);
      spent += convert(v, w.currency, displayCcy);
    }
    return { spent, count: wallets.length };
  }, [wallets, displayCcy, spentByWallet]);

  if (wallets.length === 0) {
    return (
      <View style={styles.emptyCard}>
        <Ionicons name="wallet-outline" size={28} color="#52525B" />
        <Text style={styles.emptyText}>{s.noWallets}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ModeToggle mode={mode} setMode={setMode} s={s} />

      {mode === "consolidated" ? (
        <ConsolidatedCard
          totalSpent={consolidated.spent}
          walletCount={consolidated.count}
          budget={monthlyBudget}
          ccy={displayCcy}
          s={s}
          lang={lang}
        />
      ) : (
        <>
          <FlatList
            ref={listRef}
            data={wallets}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(w) => w.id}
            onScroll={onScroll}
            scrollEventThrottle={16}
            decelerationRate="fast"
            snapToInterval={cardW}
            snapToAlignment="start"
            renderItem={({ item }) => {
              const localSpent =
                spentByWallet[item.id] ?? (item.spent_month ?? 0);
              return (
                <WalletCard
                  wallet={item}
                  spent={localSpent}
                  budget={monthlyBudget}
                  width={cardW}
                  s={s}
                  lang={lang}
                  displayCcy={displayCcy}
                />
              );
            }}
          />
          {wallets.length > 1 ? (
            <Dots count={wallets.length} active={pageIndex} />
          ) : null}
        </>
      )}
    </View>
  );
}

function ModeToggle({
  mode,
  setMode,
  s,
}: {
  mode: "separated" | "consolidated";
  setMode: (m: "separated" | "consolidated") => void;
  s: Strings;
}) {
  return (
    <View style={styles.toggleWrap}>
      <TouchableOpacity
        testID="wallet-mode-separated"
        onPress={() => setMode("separated")}
        style={[
          styles.toggleBtn,
          mode === "separated" && styles.toggleBtnActive,
        ]}
        activeOpacity={0.8}
      >
        <Ionicons
          name="wallet"
          size={14}
          color={mode === "separated" ? "#FFFFFF" : "#A1A1AA"}
        />
        <Text
          style={[
            styles.toggleText,
            mode === "separated" && styles.toggleTextActive,
          ]}
        >
          {s.separated}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="wallet-mode-consolidated"
        onPress={() => setMode("consolidated")}
        style={[
          styles.toggleBtn,
          mode === "consolidated" && styles.toggleBtnActive,
        ]}
        activeOpacity={0.8}
      >
        <Ionicons
          name="globe"
          size={14}
          color={mode === "consolidated" ? "#FFFFFF" : "#A1A1AA"}
        />
        <Text
          style={[
            styles.toggleText,
            mode === "consolidated" && styles.toggleTextActive,
          ]}
        >
          {s.consolidated}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

function WalletCard({
  wallet,
  spent,
  budget,
  width,
  s,
  lang,
  displayCcy,
}: {
  wallet: Wallet;
  spent: number;
  budget: number;
  width: number;
  s: Strings;
  lang: string;
  displayCcy: string;
}) {
  // Per-wallet "budget proxy": we don't have a separate budget per wallet
  // (Phase 2 idea). For now, the progress bar visualises spend against
  // the monthly budget *converted to this wallet's currency*. The global
  // monthlyBudget is stored in COP (base) by the BudgetContext, so we
  // always convert FROM COP regardless of which display currency the
  // user has picked.
  const walletBudget = convert(budget, "COP", wallet.currency);
  const pct = walletBudget > 0 ? Math.min((spent / walletBudget) * 100, 100) : 0;
  const [c1, c2] = progressColors(pct);
  return (
    <View style={[styles.card, { width: width - 6, marginRight: 6 }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.walletIcon, { backgroundColor: wallet.color + "22", borderColor: wallet.color + "AA" }]}>
          <Ionicons name={wallet.icon as never} size={16} color={wallet.color} />
        </View>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={styles.walletName} numberOfLines={1}>{wallet.name}</Text>
          <Text style={styles.walletCcy}>{wallet.currency}</Text>
        </View>
        {wallet.is_default ? (
          <View style={styles.defaultPill}>
            <Text style={styles.defaultPillText}>★</Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.label}>{s.spent.toUpperCase()}</Text>
      <View style={styles.amountRow}>
        <Text
          style={[styles.amountSpent, { color: c1 }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.55}
          ellipsizeMode="clip"
        >
          {formatNative(spent, lang, wallet.currency)}
        </Text>
        <Text
          style={styles.amountBudget}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.55}
          ellipsizeMode="clip"
        >
          {" "}/ {formatNative(walletBudget, lang, wallet.currency)}
        </Text>
      </View>

      <View style={styles.progressTrack}>
        <LinearGradient
          colors={[c1, c2]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.progressFill, { width: `${pct}%` }]}
        />
      </View>
      <View style={styles.footer}>
        <Text style={[styles.pct, { color: c1 }]}>{pct.toFixed(0)}%</Text>
        <Text style={styles.remaining}>
          {s.remaining}: {formatNative(Math.max(walletBudget - spent, 0), lang, wallet.currency)}
        </Text>
      </View>
    </View>
  );
}

function ConsolidatedCard({
  totalSpent,
  walletCount,
  budget,
  ccy,
  s,
  lang,
}: {
  totalSpent: number;
  walletCount: number;
  budget: number;
  ccy: string;
  s: Strings;
  lang: string;
}) {
  // The global monthlyBudget arrives in COP-base. Convert it to the
  // user's active display currency so the "spent / budget" pair speaks
  // the same units (otherwise we'd compare USD spend against COP budget
  // and the bar would be wildly wrong).
  const budgetInCcy = convert(budget, "COP", ccy);
  const pct = budgetInCcy > 0 ? Math.min((totalSpent / budgetInCcy) * 100, 100) : 0;
  const [c1, c2] = progressColors(pct);
  return (
    <ScrollView horizontal={false} style={{ width: "100%" }}>
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={[styles.walletIcon, { backgroundColor: "rgba(57,255,20,0.12)", borderColor: "rgba(57,255,20,0.45)" }]}>
            <Ionicons name="globe-outline" size={16} color="#39FF14" />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.walletName} numberOfLines={1}>
              {s.totalAcross(walletCount, ccy)}
            </Text>
            <Text style={styles.walletCcy}>{ccy}</Text>
          </View>
        </View>

        <Text style={styles.label}>{s.spent.toUpperCase()}</Text>
        <View style={styles.amountRow}>
          <Text
            style={[styles.amountSpent, { color: c1 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
            ellipsizeMode="clip"
          >
            {formatNative(totalSpent, lang, ccy)}
          </Text>
          <Text
            style={styles.amountBudget}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
            ellipsizeMode="clip"
          >
            {" "}/ {formatNative(budgetInCcy, lang, ccy)}
          </Text>
        </View>

        <View style={styles.progressTrack}>
          <LinearGradient
            colors={[c1, c2]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[styles.progressFill, { width: `${pct}%` }]}
          />
        </View>
        <View style={styles.footer}>
          <Text style={[styles.pct, { color: c1 }]}>{pct.toFixed(0)}%</Text>
          <Text style={styles.remaining}>
            {s.remaining}: {formatNative(Math.max(budgetInCcy - totalSpent, 0), lang, ccy)}
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function Dots({ count, active }: { count: number; active: number }) {
  return (
    <View style={styles.dotsRow}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={[styles.dot, i === active && styles.dotActive]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 20 },
  toggleWrap: {
    flexDirection: "row",
    alignSelf: "center",
    backgroundColor: "#0F0F13",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 4,
    marginBottom: 10,
    gap: 4,
  },
  toggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  toggleBtnActive: { backgroundColor: "#8B5CF6" },
  toggleText: { color: "#A1A1AA", fontSize: 12, fontWeight: "700" },
  toggleTextActive: { color: "#FFFFFF" },
  card: {
    backgroundColor: "#0F0F13",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 22,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  walletIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  walletName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  walletCcy: { color: "#71717A", fontSize: 11, marginTop: 2, letterSpacing: 0.8 },
  defaultPill: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(245,158,11,0.18)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  defaultPillText: { color: "#F59E0B", fontSize: 12, fontWeight: "700" },
  label: {
    color: "#71717A",
    fontSize: 10,
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  amountRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginTop: 8,
    // The row holds two side-by-side Text nodes (spent / budget). On a
    // narrow phone the largest currencies ($2,000,000.00 COP) need to
    // squeeze gracefully — flexShrink + adjustsFontSizeToFit on each
    // text combine to prevent the "$948…" ellipsis that appeared after
    // we forced 2 decimals everywhere.
    flexWrap: "nowrap",
    overflow: "hidden",
  },
  amountSpent: {
    // 20 (was 22/34) keeps the longest realistic string —
    // "$2,000,000.00" / "$2.000.000,00" — side-by-side with the budget
    // text on a 360 px-wide phone WITHOUT ellipsis. adjustsFontSizeToFit
    // with a generous minimumFontScale (0.55) handles even larger COP
    // figures gracefully — it shrinks the visible glyphs in-place
    // instead of replacing the tail with "…".
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.3,
    flexShrink: 1,
    flexGrow: 0,
    minWidth: 0,
  },
  amountBudget: {
    color: "#52525B",
    fontSize: 12,
    marginLeft: 6,
    marginBottom: 2,
    flexShrink: 1,
    flexGrow: 0,
    minWidth: 0,
  },
  progressTrack: {
    height: 8,
    backgroundColor: "#27272A",
    borderRadius: 4,
    overflow: "hidden",
    marginTop: 16,
  },
  progressFill: { height: "100%", borderRadius: 4 },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  pct: { fontSize: 13, fontWeight: "700" },
  remaining: { color: "#A1A1AA", fontSize: 12 },
  dotsRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 10,
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#3F3F46",
  },
  dotActive: { backgroundColor: "#8B5CF6", width: 18 },
  emptyCard: {
    backgroundColor: "#0F0F13",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 24,
    alignItems: "center",
    marginBottom: 24,
  },
  emptyText: {
    color: "#71717A",
    fontSize: 13,
    marginTop: 10,
    textAlign: "center",
  },
});

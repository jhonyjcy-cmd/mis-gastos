import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { getLocaleFor } from "@/src/utils/format";
import type { Lang } from "@/src/i18n";

type Props = {
  /** YYYY-MM or "all" (show all expenses). */
  value: string;
  onChange: (value: string) => void;
  lang: Lang;
  allLabel: string;
};

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return `${ny}-${pad(nm)}`;
}

function formatMonthLabel(ym: string, lang: Lang): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 1, 1);
  try {
    const s = new Intl.DateTimeFormat(getLocaleFor(lang), {
      month: "long",
      year: "numeric",
    }).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch {
    return `${pad(m)}/${y}`;
  }
}

export default function MonthSelector({
  value,
  onChange,
  lang,
  allLabel,
}: Props) {
  const isAll = value === "all";
  const label = isAll ? allLabel : formatMonthLabel(value, lang);

  const goPrev = () => {
    if (isAll) {
      const d = new Date();
      onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
      return;
    }
    onChange(addMonths(value, -1));
  };
  const goNext = () => {
    if (isAll) {
      const d = new Date();
      onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
      return;
    }
    onChange(addMonths(value, 1));
  };
  const toggleAll = () => {
    if (isAll) {
      const d = new Date();
      onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    } else {
      onChange("all");
    }
  };

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        testID="month-prev"
        onPress={goPrev}
        style={styles.iconBtn}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        activeOpacity={0.6}
      >
        <Ionicons name="chevron-back" size={20} color="#A78BFA" />
      </TouchableOpacity>

      <TouchableOpacity
        testID="month-toggle-all"
        onPress={toggleAll}
        style={styles.labelBtn}
        activeOpacity={0.7}
      >
        <Ionicons
          name={isAll ? "infinite-outline" : "calendar-outline"}
          size={16}
          color="#A78BFA"
        />
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        testID="month-next"
        onPress={goNext}
        style={styles.iconBtn}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        activeOpacity={0.6}
      >
        <Ionicons name="chevron-forward" size={20} color="#A78BFA" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0F0F13",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#27272A",
    paddingHorizontal: 6,
    paddingVertical: 6,
    marginBottom: 14,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  labelBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 8,
  },
  label: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.3,
    textTransform: "capitalize",
  },
});

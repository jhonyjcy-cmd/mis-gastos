import { useMemo } from "react";
import { View, Text, StyleSheet } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { useI18n } from "@/src/i18n";
import { formatMoney } from "@/src/utils/format";

type Item = { categoria: string; monto: number };

type Props = {
  data: Item[];
  title: string;
};

const COLORS = [
  "#8B5CF6", // violet
  "#39FF14", // neon green
  "#F59E0B", // amber
  "#EF4444", // red
  "#06B6D4", // cyan
  "#EC4899", // pink
  "#A78BFA", // light violet
  "#22D3EE", // sky
  "#84CC16", // lime
  "#F97316", // orange
];

export default function CategoryDonut({ data, title }: Props) {
  const { lang, catLabel, currency } = useI18n();

  const { totals, total } = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of data) {
      const key = g.categoria || "Others";
      map.set(key, (map.get(key) || 0) + (Number(g.monto) || 0));
    }
    const arr = Array.from(map.entries())
      .map(([categoria, monto]) => ({ categoria, monto }))
      .sort((a, b) => b.monto - a.monto);
    const t = arr.reduce((acc, x) => acc + x.monto, 0);
    return { totals: arr, total: t };
  }, [data]);

  if (total <= 0) return null;

  // Donut geometry
  const size = 130;
  const stroke = 22;
  const radius = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * radius;

  // Compute stroke segments
  let acc = 0;
  const segments = totals.map((it, i) => {
    const pct = it.monto / total;
    const dash = pct * circ;
    const gap = circ - dash;
    const offset = -acc * circ;
    acc += pct;
    return {
      key: it.categoria,
      color: COLORS[i % COLORS.length],
      dash,
      gap,
      offset,
      pct,
    };
  });

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.row}>
        <View style={{ width: size, height: size }}>
          <Svg width={size} height={size}>
            <G rotation={-90} originX={cx} originY={cy}>
              {/* background ring */}
              <Circle
                cx={cx}
                cy={cy}
                r={radius}
                stroke="#1F1F23"
                strokeWidth={stroke}
                fill="none"
              />
              {segments.map((s) => (
                <Circle
                  key={s.key}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  stroke={s.color}
                  strokeWidth={stroke}
                  fill="none"
                  strokeDasharray={`${s.dash} ${s.gap}`}
                  strokeDashoffset={s.offset}
                  strokeLinecap="butt"
                />
              ))}
            </G>
          </Svg>
          <View style={styles.centerLabel} pointerEvents="none">
            <Text style={styles.centerPct}>
              {segments.length > 0
                ? `${Math.round(segments[0].pct * 100)}%`
                : ""}
            </Text>
            <Text style={styles.centerCat} numberOfLines={1}>
              {segments[0] ? catLabel(segments[0].key) : ""}
            </Text>
          </View>
        </View>

        <View style={styles.legend}>
          {segments.slice(0, 5).map((s) => (
            <View key={s.key} style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: s.color }]} />
              <Text style={styles.legendName} numberOfLines={1}>
                {catLabel(s.key)}
              </Text>
              <Text style={styles.legendPct}>
                {Math.round(s.pct * 100)}%
              </Text>
            </View>
          ))}
          {segments.length > 5 ? (
            <Text style={styles.legendMore}>+{segments.length - 5}</Text>
          ) : null}
        </View>
      </View>
      <Text style={styles.totalLabel}>{formatMoney(total, lang, currency)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#0F0F13",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 18,
    marginBottom: 18,
  },
  title: {
    color: "#71717A",
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "600",
    textTransform: "uppercase",
    marginBottom: 12,
  },
  row: { flexDirection: "row", alignItems: "center" },
  centerLabel: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  centerPct: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "700",
  },
  centerCat: {
    color: "#A1A1AA",
    fontSize: 11,
    marginTop: 2,
    maxWidth: 80,
    textAlign: "center",
  },
  legend: {
    flex: 1,
    marginLeft: 18,
    gap: 6,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  legendName: {
    color: "#E4E4E7",
    fontSize: 13,
    flex: 1,
  },
  legendPct: {
    color: "#A1A1AA",
    fontSize: 12,
    fontWeight: "600",
    marginLeft: 6,
  },
  legendMore: {
    color: "#52525B",
    fontSize: 11,
    marginTop: 2,
    marginLeft: 18,
  },
  totalLabel: {
    color: "#39FF14",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 10,
    textAlign: "right",
  },
});

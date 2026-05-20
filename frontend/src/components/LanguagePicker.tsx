import { useMemo } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Pressable,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "@/src/i18n";
import { REGIONS, type Region } from "@/src/utils/currency";
import FlagIcon from "@/src/components/FlagIcon";
import { useFeatureFlag } from "@/src/state/remoteConfig";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * Country + currency picker. Each row picks a UI language AND a display
 * currency in a single tap (e.g. "Colombia" → es UI + COP $, "México" →
 * es UI + MXN $, "España" → es UI + EUR €).
 *
 * The list is FILTERED by Remote Config flags so we can suspend a
 * currency in seconds if an FX provider goes down (e.g. AED) without
 * having to ship a new build. Each flag is opt-IN (default `true`).
 */
export default function LanguagePicker({ visible, onClose }: Props) {
  const { region, setRegion, t } = useI18n();
  const insets = useSafeAreaInsets();

  // Each AED/RUB row is independently feature-flagged. Future
  // currencies can be added by extending REMOTE_CONFIG_DEFAULTS +
  // wiring a check below.
  const aedEnabled = useFeatureFlag("currency_AED_enabled");
  const rubEnabled = useFeatureFlag("currency_RUB_enabled");

  const visibleRegions = useMemo<Region[]>(() => {
    return REGIONS.filter((r) => {
      const c = (r.currency || "").toUpperCase();
      if (c === "AED" && !aedEnabled) return false;
      if (c === "RUB" && !rubEnabled) return false;
      return true;
    });
  }, [aedEnabled, rubEnabled]);

  const onSelect = (r: Region) => {
    setRegion(r.id);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onPress={() => {}}
        >
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <Text style={styles.title}>{t.selectLanguage}</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              testID="lang-close-btn"
            >
              <Ionicons name="close" size={22} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <FlatList
            data={visibleRegions}
            keyExtractor={(r) => r.id}
            renderItem={({ item }) => {
              const active = item.id === region.id;
              return (
                <TouchableOpacity
                  testID={`region-option-${item.id}`}
                  onPress={() => onSelect(item)}
                  activeOpacity={0.7}
                  style={[styles.row, active && styles.rowActive]}
                >
                  <FlagIcon code={item.flagCode} size={32} />
                  <View style={styles.labelCol}>
                    <Text
                      style={[styles.name, active && styles.nameActive]}
                      numberOfLines={1}
                    >
                      {item.native}
                    </Text>
                    <Text style={styles.ccyLine}>
                      {item.currency} · {item.langCode.toUpperCase()}
                    </Text>
                  </View>
                  {active ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color="#8B5CF6"
                    />
                  ) : (
                    <Text style={styles.code}>{item.id.toUpperCase()}</Text>
                  )}
                </TouchableOpacity>
              );
            }}
            ItemSeparatorComponent={() => <View style={styles.sep} />}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#0F0F13",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderTopColor: "#27272A",
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: "85%",
  },
  handle: {
    alignSelf: "center",
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#3F3F46",
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  title: { color: "#FFFFFF", fontSize: 18, fontWeight: "700" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    gap: 12,
  },
  rowActive: {
    backgroundColor: "rgba(139,92,246,0.12)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.45)",
  },
  labelCol: { flex: 1 },
  name: { color: "#E4E4E7", fontSize: 16, fontWeight: "500" },
  nameActive: { color: "#FFFFFF", fontWeight: "700" },
  ccyLine: {
    color: "#71717A",
    fontSize: 11,
    marginTop: 2,
    letterSpacing: 0.8,
    fontWeight: "600",
  },
  code: {
    color: "#52525B",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  sep: { height: 1, backgroundColor: "rgba(39,39,42,0.5)" },
});

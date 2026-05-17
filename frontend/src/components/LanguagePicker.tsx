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
import {
  SUPPORTED_LANGS,
  LANG_LABEL,
  useI18n,
  type Lang,
} from "@/src/i18n";
import FlagIcon from "@/src/components/FlagIcon";

type Props = {
  visible: boolean;
  onClose: () => void;
};

export default function LanguagePicker({ visible, onClose }: Props) {
  const { lang, setLang, t } = useI18n();
  const insets = useSafeAreaInsets();

  const onSelect = (l: Lang) => {
    setLang(l);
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
            data={SUPPORTED_LANGS}
            keyExtractor={(l) => l}
            renderItem={({ item }) => {
              const info = LANG_LABEL[item];
              const active = item === lang;
              return (
                <TouchableOpacity
                  testID={`lang-option-${item}`}
                  onPress={() => onSelect(item)}
                  activeOpacity={0.7}
                  style={[styles.row, active && styles.rowActive]}
                >
                  <FlagIcon code={item} size={32} />
                  <Text style={[styles.name, active && styles.nameActive]}>
                    {info.native}
                  </Text>
                  {active ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color="#8B5CF6"
                    />
                  ) : (
                    <Text style={styles.code}>{item.toUpperCase()}</Text>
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
    maxHeight: "75%",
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
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  rowActive: {
    backgroundColor: "rgba(139,92,246,0.12)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.45)",
  },
  flag: { fontSize: 24, marginRight: 14 },
  name: { color: "#E4E4E7", fontSize: 16, flex: 1, fontWeight: "500" },
  nameActive: { color: "#FFFFFF", fontWeight: "700" },
  code: {
    color: "#52525B",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  sep: { height: 1, backgroundColor: "rgba(39,39,42,0.5)" },
});

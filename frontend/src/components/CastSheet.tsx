import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  Platform,
} from "react-native";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "@/src/i18n";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * Cast-to-TV info sheet. Expo Go cannot directly drive Chromecast / AirPlay
 * (those SDKs require a custom dev build), so we expose the next-best UX:
 * a polished modal that explains the user how to launch their phone's
 * native screen-mirroring so the dashboard, donut chart and expense list
 * appear on a Smart TV.
 */
export default function CastSheet({ visible, onClose }: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}
        >
          <View style={styles.handle} />

          <View style={styles.iconHero}>
            <MaterialIcons name="cast" size={32} color="#39FF14" />
          </View>

          <Text style={styles.title}>{t.castTitle}</Text>
          <Text style={styles.subtitle}>{t.castSubtitle}</Text>

          <View style={styles.steps}>
            <Step number="1" text={t.castStep1} />
            <Step
              number="2"
              text={Platform.OS === "android" ? t.castStep2Android : t.castStep2iOS}
              icon={Platform.OS === "android" ? "logo-google" : "logo-apple"}
            />
          </View>

          <TouchableOpacity
            testID="cast-got-it"
            style={styles.cta}
            onPress={onClose}
            activeOpacity={0.85}
          >
            <Text style={styles.ctaLabel}>{t.castGotIt}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Step({
  number,
  text,
  icon,
}: {
  number: string;
  text: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepNumber}>
        <Text style={styles.stepNumberLabel}>{number}</Text>
      </View>
      <Text style={styles.stepText}>
        {icon ? (
          <>
            <Ionicons name={icon} size={14} color="#A1A1AA" />{"  "}
          </>
        ) : null}
        {text}
      </Text>
    </View>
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
    marginBottom: 18,
  },
  iconHero: {
    alignSelf: "center",
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(57,255,20,0.12)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.45)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
  },
  subtitle: {
    color: "#A1A1AA",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 8,
    marginBottom: 18,
  },
  steps: { marginVertical: 6 },
  stepRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#27272A",
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(57,255,20,0.18)",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumberLabel: { color: "#39FF14", fontSize: 13, fontWeight: "700" },
  stepText: {
    color: "#E4E4E7",
    fontSize: 13,
    lineHeight: 19,
    flex: 1,
  },
  cta: {
    marginTop: 16,
    backgroundColor: "#39FF14",
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaLabel: { color: "#0A0A0A", fontSize: 15, fontWeight: "700" },
});

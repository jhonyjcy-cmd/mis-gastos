import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "@/src/i18n";

type Props = {
  visible: boolean;
  onClose: () => void;
  onTakePhoto: () => void;
  onPickFromGallery: () => void;
};

/**
 * Custom bottom-sheet replacement for `Alert.alert` so we can FORCE the dark
 * background + pure-white text. Native alerts on some Android skins render
 * the labels in a near-invisible color when the system is in dark mode.
 */
export default function AddReceiptSheet({
  visible,
  onClose,
  onTakePhoto,
  onPickFromGallery,
}: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();

  const handle = (fn: () => void) => () => {
    // 1) Fire the native picker FIRST. On Android, dismissing the React
    //    Modal in the same tick as launching the camera/gallery races the
    //    activity lifecycle and the picker silently fails — that's the bug
    //    the user reported as "el modal se abre pero los botones no
    //    ejecutan ninguna acción".
    // 2) Then close OUR sheet a tick later so its fade-out animation runs
    //    behind the picker (the OS picker overlays everything anyway, so
    //    the user never sees the sheet still visible).
    try {
      fn();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.log("AddReceiptSheet handle error", e);
    }
    setTimeout(onClose, 350);
  };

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
          style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}
        >
          <View style={styles.handle} />

          <Text style={styles.title}>{t.addReceipt}</Text>
          <Text style={styles.subtitle}>{t.chooseSource}</Text>

          <TouchableOpacity
            testID="sheet-take-photo"
            style={styles.action}
            onPress={handle(onTakePhoto)}
            activeOpacity={0.7}
          >
            <View style={[styles.iconWrap, { backgroundColor: "rgba(139,92,246,0.18)", borderColor: "rgba(139,92,246,0.55)" }]}>
              <Ionicons name="camera" size={22} color="#A78BFA" />
            </View>
            <Text style={styles.actionLabel}>{t.takePhoto}</Text>
            <Ionicons name="chevron-forward" size={18} color="#71717A" />
          </TouchableOpacity>

          <TouchableOpacity
            testID="sheet-from-gallery"
            style={styles.action}
            onPress={handle(onPickFromGallery)}
            activeOpacity={0.7}
          >
            <View style={[styles.iconWrap, { backgroundColor: "rgba(57,255,20,0.14)", borderColor: "rgba(57,255,20,0.5)" }]}>
              <Ionicons name="images" size={22} color="#39FF14" />
            </View>
            <Text style={styles.actionLabel}>{t.fromGallery}</Text>
            <Ionicons name="chevron-forward" size={18} color="#71717A" />
          </TouchableOpacity>

          <TouchableOpacity
            testID="sheet-cancel"
            style={styles.cancelBtn}
            onPress={onClose}
            activeOpacity={0.6}
          >
            <Text style={styles.cancelLabel}>{t.cancel}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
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
    // Force a dark surface — never inherit from system theme.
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
  title: {
    color: "#FFFFFF", // pure white forced
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
  },
  subtitle: {
    color: "#E4E4E7",
    fontSize: 14,
    textAlign: "center",
    marginTop: 6,
    marginBottom: 22,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#27272A",
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    gap: 14,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionLabel: {
    color: "#FFFFFF", // pure white forced
    fontSize: 16,
    fontWeight: "600",
    flex: 1,
  },
  cancelBtn: {
    marginTop: 8,
    paddingVertical: 14,
    alignItems: "center",
    backgroundColor: "#0F0F13",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#3F3F46",
  },
  cancelLabel: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
  },
});

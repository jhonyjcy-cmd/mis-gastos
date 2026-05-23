/**
 * LegalConsentModal — first-run gate that requires the user to accept
 * the Terms of Service and Privacy Policy before they can use the app.
 *
 * Render contract:
 *   <LegalConsentProvider>                  // owns the AsyncStorage flag
 *     <LegalConsentModal />                 // renders nothing if accepted
 *     {/_ rest of the app _/}
 *   </LegalConsentProvider>
 *
 * Why a full-screen Modal (not a route)?
 *   The user must NOT be able to bypass it via back-gesture, deep link,
 *   or the share extension. A modal with no dismissal handler is the
 *   simplest mechanism to make the consent unavoidable.
 */
import React, { useState } from "react";
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useI18n } from "@/src/i18n";
import { getLegalPack } from "@/src/i18n/legal";
import { useLegalConsent } from "@/src/state/legalConsent";

export function LegalConsentModal() {
  const { lang } = useI18n();
  const t = getLegalPack(lang);
  const { accepted, accept } = useLegalConsent();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);

  // While storage is still loading we paint nothing — avoids a
  // one-frame flash of the modal on returning users.
  if (accepted === undefined || accepted === true) return null;

  const onAccept = async () => {
    setBusy(true);
    try {
      await accept();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      // Important: NO onRequestClose handler — Android back button is
      // a no-op while the consent is pending.
      statusBarTranslucent
    >
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark" size={48} color="#39FF14" />
        </View>
        <Text style={styles.title}>{t.legalTitle}</Text>
        <Text style={styles.subtitle}>{t.legalSubtitle}</Text>

        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator
        >
          <Text style={styles.sectionHeader}>{t.legalSection1Title}</Text>
          <Text style={styles.bodyText}>{t.legalSection1Body}</Text>

          <Text style={styles.sectionHeader}>{t.legalSection2Title}</Text>
          <Text style={styles.bodyText}>{t.legalSection2Body}</Text>

          <Text style={styles.sectionHeader}>{t.legalSection3Title}</Text>
          <Text style={styles.bodyText}>{t.legalSection3Body}</Text>

          <Text style={styles.sectionHeader}>{t.legalSection4Title}</Text>
          <Text style={styles.bodyText}>{t.legalSection4Body}</Text>
        </ScrollView>

        <TouchableOpacity
          testID="legal-accept-btn"
          onPress={onAccept}
          disabled={busy}
          style={[styles.acceptBtn, busy && { opacity: 0.6 }]}
          activeOpacity={0.85}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.acceptText}>{t.legalAccept}</Text>
          )}
        </TouchableOpacity>
        <Text style={styles.footnote}>{t.legalFootnote}</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#050505",
    paddingHorizontal: 24,
  },
  iconWrap: {
    alignSelf: "center",
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "#0F1F0F",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
    marginTop: 4,
  },
  subtitle: {
    color: "#A1A1AA",
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 8,
    marginBottom: 16,
  },
  bodyScroll: {
    flex: 1,
    backgroundColor: "#0F0F13",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#27272A",
    marginTop: 8,
  },
  bodyContent: {
    padding: 18,
    paddingBottom: 28,
  },
  sectionHeader: {
    color: "#39FF14",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.4,
    marginTop: 12,
    marginBottom: 6,
  },
  bodyText: {
    color: "#E4E4E7",
    fontSize: 13,
    lineHeight: 19,
  },
  acceptBtn: {
    marginTop: 18,
    backgroundColor: "#8B5CF6",
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  acceptText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  footnote: {
    color: "#52525B",
    fontSize: 11,
    textAlign: "center",
    marginTop: 10,
  },
});

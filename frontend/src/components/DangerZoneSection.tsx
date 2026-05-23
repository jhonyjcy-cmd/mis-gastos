/**
 * DangerZoneSection — lives inside the Settings screen and exposes the
 * "Delete account & data" action required by Apple App Review.
 *
 * UX contract:
 *   1. First tap shows a confirmation Alert (two-step destruction).
 *   2. On confirm we hit POST /api/account/delete which wipes Supabase
 *      + MongoDB and re-seeds the default wallet.
 *   3. The local consent flag is cleared so the user is shown the
 *      legal modal again on the next launch — mirrors the "fresh
 *      install" expectation.
 */
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useI18n } from "@/src/i18n";
import { getLegalPack } from "@/src/i18n/legal";
import { useLegalConsent } from "@/src/state/legalConsent";

const BACKEND_URL =
  process.env.EXPO_PUBLIC_BACKEND_URL || process.env.EXPO_BACKEND_URL || "";

async function postDelete(): Promise<void> {
  const url = `${BACKEND_URL}/api/account/delete`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new Error(`HTTP ${r.status} ${text}`.trim());
  }
}

/** Two-step destructive confirmation. Works on both native (Alert API)
 *  and web (where Alert.alert renders silently — we fall back to the
 *  browser's confirm()).
 */
function confirmDestructive(
  title: string,
  message: string,
  cancelLabel: string,
  confirmLabel: string,
  onConfirm: () => void
) {
  if (Platform.OS === "web") {
    // eslint-disable-next-line no-alert
    const ok = typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`);
    if (ok) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: cancelLabel, style: "cancel" },
    { text: confirmLabel, style: "destructive", onPress: onConfirm },
  ]);
}

export function DangerZoneSection() {
  const { lang, t: tBase } = useI18n();
  const t = { ...getLegalPack(lang), cancel: tBase.cancel };
  const { reset } = useLegalConsent();
  const [busy, setBusy] = useState(false);

  const doDelete = async () => {
    setBusy(true);
    try {
      await postDelete();
      // Reset the legal-consent flag so the legal modal shows again on
      // the next launch — mirrors a true "fresh install".
      await reset();
      // Tell the user we're done. Re-uses the same web/native dispatch.
      if (Platform.OS === "web") {
        // eslint-disable-next-line no-alert
        if (typeof window !== "undefined") window.alert(t.deleteAccountDone);
      } else {
        Alert.alert(t.deleteAccountDoneTitle, t.deleteAccountDone);
      }
    } catch (e: any) {
      const msg = `${t.deleteAccountError}\n${String(e?.message || e)}`;
      if (Platform.OS === "web") {
        // eslint-disable-next-line no-alert
        if (typeof window !== "undefined") window.alert(msg);
      } else {
        Alert.alert(t.deleteAccountErrorTitle, msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const onPress = () => {
    confirmDestructive(
      t.deleteAccountConfirmTitle,
      t.deleteAccountConfirmBody,
      t.cancel,
      t.deleteAccountConfirmCta,
      doDelete
    );
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t.dangerZoneLabel}</Text>
      <Text style={styles.helper}>{t.deleteAccountHelper}</Text>
      <TouchableOpacity
        testID="delete-account-btn"
        onPress={onPress}
        disabled={busy}
        activeOpacity={0.85}
        style={[styles.btn, busy && { opacity: 0.6 }]}
      >
        {busy ? (
          <ActivityIndicator color="#FCA5A5" />
        ) : (
          <>
            <Ionicons name="trash-outline" size={20} color="#FCA5A5" />
            <Text style={styles.btnText}>{t.deleteAccountCta}</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 32 },
  label: {
    color: "#FCA5A5",
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  helper: {
    color: "#A1A1AA",
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#7F1D1D",
    backgroundColor: "#180808",
    gap: 10,
  },
  btnText: {
    color: "#FCA5A5",
    fontSize: 15,
    fontWeight: "700",
  },
});

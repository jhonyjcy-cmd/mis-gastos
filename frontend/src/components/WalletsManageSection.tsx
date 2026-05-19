/**
 * Settings → "Wallets" panel. Lets the user inspect every wallet they
 * have, promote one to be the default, delete obsolete ones, and create
 * a fresh wallet manually for a brand new currency.
 *
 * Backed by the same `useWallets()` context the rest of the app uses, so
 * adding/removing a wallet here propagates instantly to the Dashboard
 * carousel.
 */
import { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useI18n } from "@/src/i18n";
import { useWallets } from "@/src/state/wallets";
import { REGIONS } from "@/src/utils/currency";

type Lang =
  | "es"
  | "en"
  | "fr"
  | "de"
  | "pt"
  | "it"
  | "ja"
  | "zh"
  | "ko"
  | "ru"
  | "ar";

interface Strings {
  title: string;
  subtitle: string;
  addBtn: string;
  setDefault: string;
  default: string;
  delete: string;
  txns: (n: number) => string;
  newTitle: string;
  newName: string;
  newCurrency: string;
  newCancel: string;
  newCreate: string;
  errEmpty: string;
  errCcy: string;
  deleteConfirm: (name: string) => string;
}

const STR: Record<Lang, Strings> = {
  es: {
    title: "Mis Billeteras",
    subtitle:
      "Cada billetera es una subcuenta independiente con su propia moneda. Los gastos nunca se mezclan entre billeteras.",
    addBtn: "Crear billetera",
    setDefault: "Hacer predeterminada",
    default: "Predeterminada",
    delete: "Eliminar",
    txns: (n) => `${n} transacciones`,
    newTitle: "Nueva billetera",
    newName: "Nombre (ej: Mi Cartera USD)",
    newCurrency: "Moneda",
    newCancel: "Cancelar",
    newCreate: "Crear",
    errEmpty: "El nombre y la moneda son obligatorios.",
    errCcy: "Ya existe una billetera para esa moneda.",
    deleteConfirm: (name) => `¿Eliminar la billetera "${name}"?`,
  },
  en: {
    title: "My Wallets",
    subtitle:
      "Each wallet is an independent sub-account with its own currency. Expenses never mix across wallets.",
    addBtn: "Create wallet",
    setDefault: "Make default",
    default: "Default",
    delete: "Delete",
    txns: (n) => `${n} transactions`,
    newTitle: "New wallet",
    newName: "Name (e.g. My USD Wallet)",
    newCurrency: "Currency",
    newCancel: "Cancel",
    newCreate: "Create",
    errEmpty: "Name and currency are required.",
    errCcy: "A wallet for that currency already exists.",
    deleteConfirm: (name) => `Delete wallet "${name}"?`,
  },
  fr: {
    title: "Mes portefeuilles",
    subtitle:
      "Chaque portefeuille est un sous-compte indépendant avec sa propre devise. Les dépenses ne se mélangent jamais.",
    addBtn: "Créer un portefeuille",
    setDefault: "Définir par défaut",
    default: "Par défaut",
    delete: "Supprimer",
    txns: (n) => `${n} transactions`,
    newTitle: "Nouveau portefeuille",
    newName: "Nom",
    newCurrency: "Devise",
    newCancel: "Annuler",
    newCreate: "Créer",
    errEmpty: "Le nom et la devise sont requis.",
    errCcy: "Un portefeuille existe déjà pour cette devise.",
    deleteConfirm: (name) => `Supprimer "${name}" ?`,
  },
  de: {
    title: "Meine Wallets",
    subtitle:
      "Jedes Wallet ist ein eigenständiges Unterkonto mit eigener Währung.",
    addBtn: "Wallet erstellen",
    setDefault: "Als Standard",
    default: "Standard",
    delete: "Löschen",
    txns: (n) => `${n} Transaktionen`,
    newTitle: "Neues Wallet",
    newName: "Name",
    newCurrency: "Währung",
    newCancel: "Abbrechen",
    newCreate: "Erstellen",
    errEmpty: "Name und Währung erforderlich.",
    errCcy: "Wallet für diese Währung existiert bereits.",
    deleteConfirm: (name) => `Wallet "${name}" löschen?`,
  },
  pt: {
    title: "Minhas Carteiras",
    subtitle: "Cada carteira é uma sub-conta independente com sua própria moeda.",
    addBtn: "Criar carteira",
    setDefault: "Tornar padrão",
    default: "Padrão",
    delete: "Excluir",
    txns: (n) => `${n} transações`,
    newTitle: "Nova carteira",
    newName: "Nome",
    newCurrency: "Moeda",
    newCancel: "Cancelar",
    newCreate: "Criar",
    errEmpty: "Nome e moeda obrigatórios.",
    errCcy: "Já existe carteira para essa moeda.",
    deleteConfirm: (name) => `Excluir "${name}"?`,
  },
  it: {
    title: "I miei portafogli",
    subtitle: "Ogni portafoglio è un sotto-conto indipendente con la sua valuta.",
    addBtn: "Crea portafoglio",
    setDefault: "Imposta predefinito",
    default: "Predefinito",
    delete: "Elimina",
    txns: (n) => `${n} transazioni`,
    newTitle: "Nuovo portafoglio",
    newName: "Nome",
    newCurrency: "Valuta",
    newCancel: "Annulla",
    newCreate: "Crea",
    errEmpty: "Nome e valuta obbligatori.",
    errCcy: "Portafoglio già esistente per questa valuta.",
    deleteConfirm: (name) => `Eliminare "${name}"?`,
  },
  ja: {
    title: "ウォレット",
    subtitle: "各ウォレットは独自の通貨を持つサブアカウントです。",
    addBtn: "ウォレットを作成",
    setDefault: "デフォルトに",
    default: "デフォルト",
    delete: "削除",
    txns: (n) => `${n} 件`,
    newTitle: "新しいウォレット",
    newName: "名前",
    newCurrency: "通貨",
    newCancel: "キャンセル",
    newCreate: "作成",
    errEmpty: "名前と通貨は必須です。",
    errCcy: "その通貨のウォレットはすでにあります。",
    deleteConfirm: (name) => `"${name}" を削除しますか?`,
  },
  zh: {
    title: "我的钱包",
    subtitle: "每个钱包都是独立子账户,使用自己的货币。",
    addBtn: "创建钱包",
    setDefault: "设为默认",
    default: "默认",
    delete: "删除",
    txns: (n) => `${n} 笔交易`,
    newTitle: "新钱包",
    newName: "名称",
    newCurrency: "货币",
    newCancel: "取消",
    newCreate: "创建",
    errEmpty: "名称和货币为必填。",
    errCcy: "该货币已有钱包。",
    deleteConfirm: (name) => `删除 "${name}"?`,
  },
  ko: {
    title: "내 지갑",
    subtitle: "각 지갑은 자체 통화의 독립 하위 계정입니다.",
    addBtn: "지갑 생성",
    setDefault: "기본으로 설정",
    default: "기본",
    delete: "삭제",
    txns: (n) => `${n}건`,
    newTitle: "새 지갑",
    newName: "이름",
    newCurrency: "통화",
    newCancel: "취소",
    newCreate: "생성",
    errEmpty: "이름과 통화는 필수입니다.",
    errCcy: "이미 해당 통화의 지갑이 있습니다.",
    deleteConfirm: (name) => `"${name}"를 삭제하시겠습니까?`,
  },
  ru: {
    title: "Мои кошельки",
    subtitle: "Каждый кошелёк — независимый суб-счёт со своей валютой.",
    addBtn: "Создать кошелёк",
    setDefault: "Сделать основным",
    default: "Основной",
    delete: "Удалить",
    txns: (n) => `${n} операций`,
    newTitle: "Новый кошелёк",
    newName: "Название",
    newCurrency: "Валюта",
    newCancel: "Отмена",
    newCreate: "Создать",
    errEmpty: "Название и валюта обязательны.",
    errCcy: "Кошелёк с этой валютой уже существует.",
    deleteConfirm: (name) => `Удалить "${name}"?`,
  },
  ar: {
    title: "محافظي",
    subtitle: "كل محفظة هي حساب فرعي مستقل بعملته الخاصة.",
    addBtn: "إنشاء محفظة",
    setDefault: "تعيين كافتراضي",
    default: "افتراضي",
    delete: "حذف",
    txns: (n) => `${n} معاملة`,
    newTitle: "محفظة جديدة",
    newName: "الاسم",
    newCurrency: "العملة",
    newCancel: "إلغاء",
    newCreate: "إنشاء",
    errEmpty: "الاسم والعملة مطلوبان.",
    errCcy: "توجد محفظة بهذه العملة بالفعل.",
    deleteConfirm: (name) => `حذف "${name}"؟`,
  },
};

function pickStrings(lang: string): Strings {
  return STR[lang as Lang] || STR.en;
}

export default function WalletsManageSection() {
  const { lang } = useI18n();
  const s = pickStrings(lang);
  const {
    wallets,
    createWallet,
    deleteWallet,
    setDefaultWallet,
  } = useWallets();
  const [modalOpen, setModalOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [name, setName] = useState("");
  const [pickCcy, setPickCcy] = useState<string>("USD");

  // Build a list of currencies not yet assigned to a wallet. We only show
  // currencies from REGIONS to keep the picker manageable and the FX
  // table guaranteed to know them.
  const availableCurrencies = useMemo(() => {
    const taken = new Set(wallets.map((w) => w.currency.toUpperCase()));
    const seen = new Set<string>();
    const out: { code: string; flag: string; name: string }[] = [];
    for (const r of REGIONS) {
      const code = r.currency.toUpperCase();
      if (taken.has(code) || seen.has(code)) continue;
      seen.add(code);
      out.push({ code, flag: r.flagCode || "", name: r.native || code });
    }
    return out;
  }, [wallets]);

  const openModal = () => {
    setName("");
    setPickCcy(availableCurrencies[0]?.code || "USD");
    setModalOpen(true);
  };

  const confirmCreate = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || !pickCcy) {
      Alert.alert(s.title, s.errEmpty);
      return;
    }
    setWorking(true);
    const w = await createWallet(trimmedName, pickCcy);
    setWorking(false);
    if (!w) {
      Alert.alert(s.title, s.errCcy);
      return;
    }
    setModalOpen(false);
  };

  const onDelete = (walletId: string, walletName: string) => {
    Alert.alert(s.title, s.deleteConfirm(walletName), [
      { text: s.newCancel, style: "cancel" },
      {
        text: s.delete,
        style: "destructive",
        onPress: async () => {
          const res = await deleteWallet(walletId);
          if (!res.ok && res.message) {
            Alert.alert(s.title, res.message);
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="wallet-outline" size={22} color="#8B5CF6" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {s.title} ({wallets.length})
          </Text>
        </View>
      </View>
      <Text style={styles.subtitle}>{s.subtitle}</Text>

      <View style={{ gap: 10 }}>
        {wallets.map((w) => (
          <View key={w.id} style={styles.row}>
            <View
              style={[
                styles.rowIcon,
                {
                  backgroundColor: w.color + "22",
                  borderColor: w.color + "AA",
                },
              ]}
            >
              <Ionicons name={w.icon as never} size={16} color={w.color} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowName} numberOfLines={1}>
                {w.name}
              </Text>
              <Text style={styles.rowMeta}>
                {w.currency} · {s.txns(w.transactions || 0)}
              </Text>
            </View>
            {w.is_default ? (
              <View style={styles.defaultPill}>
                <Ionicons name="star" size={10} color="#F59E0B" />
                <Text style={styles.defaultPillText}>{s.default}</Text>
              </View>
            ) : (
              <TouchableOpacity
                testID={`set-default-${w.id}`}
                onPress={() => setDefaultWallet(w.id)}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                style={styles.actionBtn}
              >
                <Ionicons name="star-outline" size={16} color="#A1A1AA" />
              </TouchableOpacity>
            )}
            {!w.is_default ? (
              <TouchableOpacity
                testID={`delete-wallet-${w.id}`}
                onPress={() => onDelete(w.id, w.name)}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                style={styles.actionBtn}
              >
                <Ionicons name="trash-outline" size={16} color="#EF4444" />
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
      </View>

      <TouchableOpacity
        testID="add-wallet-btn"
        onPress={openModal}
        style={styles.addBtn}
        activeOpacity={0.85}
      >
        <Ionicons name="add-circle-outline" size={18} color="#8B5CF6" />
        <Text style={styles.addBtnText}>{s.addBtn}</Text>
      </TouchableOpacity>

      <Modal visible={modalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{s.newTitle}</Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <Ionicons name="close" size={22} color="#A1A1AA" />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalLabel}>{s.newName}</Text>
            <TextInput
              testID="new-wallet-name"
              value={name}
              onChangeText={setName}
              placeholder={s.newName}
              placeholderTextColor="#52525B"
              style={styles.modalInput}
            />
            <Text style={styles.modalLabel}>{s.newCurrency}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginVertical: 8 }}
            >
              {availableCurrencies.map((c) => {
                const active = c.code === pickCcy;
                return (
                  <TouchableOpacity
                    key={c.code}
                    testID={`pick-ccy-${c.code}`}
                    onPress={() => setPickCcy(c.code)}
                    style={[
                      styles.ccyPill,
                      active && styles.ccyPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.ccyPillText,
                        active && styles.ccyPillTextActive,
                      ]}
                    >
                      {c.code}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setModalOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>{s.newCancel}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="confirm-new-wallet"
                onPress={confirmCreate}
                disabled={working}
                style={[styles.modalBtn, styles.modalBtnPrimary]}
              >
                {working ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalBtnPrimaryText}>{s.newCreate}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#0F0F13",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 16,
    marginTop: 24,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(139,92,246,0.12)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  subtitle: {
    color: "#A1A1AA",
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#050505",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1F1F23",
    padding: 12,
    gap: 12,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  rowName: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  rowMeta: { color: "#71717A", fontSize: 11, marginTop: 2 },
  defaultPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(245,158,11,0.12)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.45)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  defaultPillText: { color: "#F59E0B", fontSize: 10, fontWeight: "700" },
  actionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(139,92,246,0.12)",
    borderWidth: 1,
    borderColor: "rgba(139,92,246,0.45)",
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 14,
  },
  addBtnText: { color: "#8B5CF6", fontSize: 14, fontWeight: "700" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.8)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#0F0F13",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#27272A",
    padding: 20,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  modalTitle: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" },
  modalLabel: { color: "#71717A", fontSize: 11, fontWeight: "700", marginTop: 8, letterSpacing: 0.8 },
  modalInput: {
    backgroundColor: "#050505",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#27272A",
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#FFFFFF",
    fontSize: 14,
    marginTop: 6,
  },
  ccyPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#27272A",
    marginRight: 8,
    backgroundColor: "#050505",
  },
  ccyPillActive: { backgroundColor: "#8B5CF6", borderColor: "#8B5CF6" },
  ccyPillText: { color: "#A1A1AA", fontSize: 13, fontWeight: "700" },
  ccyPillTextActive: { color: "#FFFFFF" },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnGhost: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "#27272A",
  },
  modalBtnGhostText: { color: "#A1A1AA", fontWeight: "600" },
  modalBtnPrimary: { backgroundColor: "#8B5CF6" },
  modalBtnPrimaryText: { color: "#FFFFFF", fontWeight: "700" },
});

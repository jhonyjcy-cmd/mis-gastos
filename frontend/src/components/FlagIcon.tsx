import { SvgXml } from "react-native-svg";
import { View, StyleSheet } from "react-native";
import AD from "country-flag-icons/string/3x2/AD";
import CN from "country-flag-icons/string/3x2/CN";
import DE from "country-flag-icons/string/3x2/DE";
import ES from "country-flag-icons/string/3x2/ES";
import FR from "country-flag-icons/string/3x2/FR";
import GB from "country-flag-icons/string/3x2/GB";
import IT from "country-flag-icons/string/3x2/IT";
import JP from "country-flag-icons/string/3x2/JP";
import KR from "country-flag-icons/string/3x2/KR";
import PT from "country-flag-icons/string/3x2/PT";
import RU from "country-flag-icons/string/3x2/RU";
import US from "country-flag-icons/string/3x2/US";

// Map app-language code → ISO 3166-1 alpha-2 country code for the flag SVG.
export const LANG_FLAG_CODE: Record<string, string> = {
  es: "ES",
  en: "US",
  fr: "FR",
  de: "DE",
  pt: "PT",
  it: "IT",
  ja: "JP",
  zh: "CN",
  ko: "KR",
  ru: "RU",
};

const SVGS: Record<string, string> = {
  AD,
  CN,
  DE,
  ES,
  FR,
  GB,
  IT,
  JP,
  KR,
  PT,
  RU,
  US,
};

type Props = {
  /** ISO 3166-1 alpha-2 country code OR app language code (es/en/...). */
  code: string;
  size?: number;
  rounded?: boolean;
};

export default function FlagIcon({ code, size = 28, rounded = true }: Props) {
  const country = LANG_FLAG_CODE[code.toLowerCase()] || code.toUpperCase();
  const xml = SVGS[country] || SVGS.GB;
  // viewBox is 22.5x15 (3x2 ratio), so width=size, height=size*2/3
  const w = size;
  const h = Math.round((size * 2) / 3);
  return (
    <View
      style={[
        styles.wrap,
        rounded && styles.rounded,
        { width: w, height: h },
      ]}
    >
      <SvgXml xml={xml} width={w} height={h} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: "hidden",
    backgroundColor: "#1F1F23",
  },
  rounded: { borderRadius: 4 },
});

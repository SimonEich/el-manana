/**
 * Länder (ISO-3166-1 alpha-2) mit Flaggen-Emoji und deutschem Namen.
 * Keine Browser-Abhängigkeiten – wird auch vom KI-Connector verwendet.
 */

const CODES =
  "AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW".split(
    " ",
  );

/** Zuerst angezeigt (Nachbarländer und häufige Reiseziele). */
export const POPULAR = ["CH", "DE", "AT", "IT", "FR", "LI", "ES", "PT", "NL", "GB", "US", "GR", "HR"];

export function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "🏳️";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

let names: Intl.DisplayNames | null = null;
export function countryName(code: string): string {
  try {
    names ??= new Intl.DisplayNames(["de-CH", "de"], { type: "region" });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

export interface Country {
  code: string;
  name: string;
  flag: string;
}

export function allCountries(): Country[] {
  return CODES.map((code) => ({ code, name: countryName(code), flag: flag(code) })).sort((a, b) =>
    a.name.localeCompare(b.name, "de-CH"),
  );
}

export function isCountryCode(code: string): boolean {
  return CODES.includes(code);
}

/** Findet ein Land über Code oder (deutschen) Namen. */
export function findCountry(input: string): Country | undefined {
  const q = input.trim().toLowerCase();
  if (!q) return undefined;
  const list = allCountries();
  return list.find((c) => c.code.toLowerCase() === q) ?? list.find((c) => c.name.toLowerCase() === q);
}

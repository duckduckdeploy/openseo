/** The usual search language of a country, for a sensible default when only the country is known. */
const COUNTRY_LANGUAGE: Record<string, string> = {
  us: "en", gb: "en", ca: "en", au: "en", nz: "en", ie: "en", in: "en", za: "en", sg: "en",
  es: "es", mx: "es", ar: "es", co: "es", cl: "es", pe: "es",
  fr: "fr", be: "fr", de: "de", at: "de", ch: "de", it: "it", pt: "pt", br: "pt", nl: "nl",
  pl: "pl", se: "sv", dk: "da", tr: "tr", sa: "ar", ae: "ar", eg: "ar", jp: "ja", kr: "ko", cn: "zh", tw: "zh",
};
export const languageFor = (country: string) => COUNTRY_LANGUAGE[country.toLowerCase()] ?? "en";

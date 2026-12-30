// The locale catalogs the app can request, and the only ones the offline
// generator precaches. `scripts/build-offline.ts` imports this module, so the
// loader and the asset list cannot disagree.
interface LocaleFiles {
  [code: string]: string;
}

export const LOCALE_FILES: LocaleFiles = {
  en: "en_GB",
  ru: "ru_RU",
  az: "az_AZ",
};

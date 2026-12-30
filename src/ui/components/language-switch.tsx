// Native select for the app bar. On a failed catalog load the value returns to
// the active locale.
import { useEffect, useState } from "react";
import { LANGUAGES, LANGUAGE_SWITCH_CLASS } from "../i18n/languages.ts";
import { useShellPorts } from "../ports.ts";

export interface LanguageSwitchProps {
  className?: string;
}

export function LanguageSwitch({ className }: LanguageSwitchProps) {
  const ports = useShellPorts();
  const current = ports.locale.current();
  const [value, setValue] = useState(current);

  useEffect(() => {
    setValue(current);
  }, [current]);

  return (
    <select
      className={className ? `${LANGUAGE_SWITCH_CLASS} ${className}` : LANGUAGE_SWITCH_CLASS}
      value={value}
      aria-label={ports.strings.t("language")}
      onChange={(event) => {
        const requested = event.target.value;
        setValue(requested);
        void (async () => {
          try {
            await ports.locale.change(requested);
          } catch {
            // Keep the active locale when the catalog cannot load.
          }

          setValue(ports.locale.current());
        })();
      }}
    >
      {LANGUAGES.map((language) => (
        <option key={language.code} value={language.code}>
          {language.label}
        </option>
      ))}
    </select>
  );
}

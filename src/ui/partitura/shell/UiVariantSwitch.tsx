import { useState } from "react";
import type { ShellPorts } from "../../ports.ts";
import { switchUiVariant } from "../../ui-preference.ts";
import { Button } from "../components/index.ts";

export function UiVariantSwitch({ ports }: { ports: ShellPorts }) {
  const t = ports.strings.t;
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const apply = (variant: "classic" | "partitura") => {
    if (pending) return;
    setPending(true);
    setError("");

    const outcome = switchUiVariant(
      {
        get: (key) => ports.prefs.read(key),
        set: (key, value) => ports.prefs.write(key, value),
      },
      variant,
      ports.router.current(),
    );

    if (!outcome.ok) {
      setError(t("partitura.switchFailed"));
      setPending(false);

      return;
    }

    window.location.reload();
  };

  return (
    <div className="pt-ui-switch" data-partitura-ui-switch="">
      <h3 className="pt-ui-switch__title">{t("partitura.switchUiLabel")}</h3>
      <p className="pt-setup-note">{t("partitura.switchUiHint")}</p>
      <div className="pt-setup-actions" role="group" aria-label={t("partitura.switchUiLabel")}>
        <Button
          variant="secondary"
          data-ui-variant="classic"
          aria-pressed="false"
          disabled={pending}
          onClick={() => apply("classic")}
        >
          {t("partitura.switchClassic")}
        </Button>
        <Button variant="ghost" data-ui-variant="partitura" aria-pressed="true" disabled>
          {t("partitura.switchPartitura")}
        </Button>
      </div>
      {error ? (
        <p className="pt-setup-alert" role="alert" data-ui-variant-error="">
          {error}
        </p>
      ) : null}
    </div>
  );
}

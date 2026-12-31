import { useEffect, useRef, useState } from "react";
import type { DispatchResult } from "../../../../core/commands/result.ts";
import type { BagPatch } from "../../../../core/commands/contracts.ts";
import type { GameState } from "../../../../core/model/types.ts";
import {
  SCRIPT_IDS,
  bagEntryFromState,
  libraryErrorKey,
  loadBagPatch,
  loadPoolPatch,
  poolEntryFromState,
} from "../../../bag-model.ts";
import type {
  BagLibrary,
  LibraryBag,
  LibraryEdit,
  LibraryPool,
  ShellPorts,
} from "../../../ports.ts";
import { commandRejectionText } from "../../../screens/setup-messages.ts";
import { Button, Dialog, Field } from "../../components/index.ts";

export interface LibraryDialogProps {
  ports: ShellPorts;
  state: GameState;
  send(patch: BagPatch): DispatchResult;
  onLoaded(kind: "bag" | "pool"): void;
}

export function LibraryDialog({ ports, state, send, onLoaded }: LibraryDialogProps) {
  const t = ports.strings.t;
  const [open, setOpen] = useState(false);
  const [library, setLibrary] = useState<BagLibrary>(() => ports.library.normalize(null));
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [activeBag, setActiveBag] = useState<LibraryBag | null>(null);
  const [activePool, setActivePool] = useState<LibraryPool | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const importing = useRef<AbortController | null>(null);
  const isCustom = !SCRIPT_IDS.includes(state.script.id);
  const scriptRoles = state.script.roles ?? [];

  const hasGame =
    state.phase !== "setup" && Object.values(state.players).some((player) => player.roleId);

  const cancelImport = () => {
    importing.current?.abort();
    importing.current = null;
  };

  useEffect(() => () => cancelImport(), []);

  const changeOpen = (next: boolean) => {
    if (next) {
      const current = ports.library.read(library);
      setLibrary(current.library);
      setError(
        current.ok ? "" : t(current.error === "damaged" ? "bag.libraryDamaged" : "bag.importFail"),
      );
    } else {
      cancelImport();
    }

    setOpen(next);
  };

  const persist = async (change: LibraryEdit) => {
    const result = await ports.library.edit(library, change);

    if (change.type === "replace" && change.signal?.aborted) return result;

    if (
      result.ok ||
      result.error === "damaged" ||
      result.error === "conflict" ||
      result.error === "capacity"
    )
      setLibrary(result.library);

    setError(result.ok ? "" : t(libraryErrorKey(result.error) ?? "bag.saveFailed"));

    return result;
  };

  const saveBag = async () => {
    const value = name.trim();

    if (!value) {
      setError(t("bag.nameRequired"));

      return;
    }

    const existing = activeBag ?? library.bags.find((entry) => entry.name === value);
    const entry = bagEntryFromState(state, { name: value, existing, isCustom });
    const edit: Extract<LibraryEdit, { type: "saveBag" }> = { type: "saveBag", entry };

    if (existing) edit.expected = existing;
    const result = await persist(edit);

    if (!result.ok) {
      if (
        result.error === "conflict" &&
        !result.library.bags.some((item) => item.id === activeBag?.id)
      )
        setActiveBag(null);

      return;
    }

    setName("");
    setActiveBag(result.library.bags.find((item) => item.id === result.id) ?? null);
  };

  const savePool = async () => {
    const value = name.trim();

    if (!value) {
      setError(t("bag.nameRequired"));

      return;
    }

    const existing = activePool ?? library.pools.find((entry) => entry.name === value);
    const entry = poolEntryFromState(value, scriptRoles, existing);
    const edit: Extract<LibraryEdit, { type: "savePool" }> = { type: "savePool", entry };

    if (existing) edit.expected = existing;
    const result = await persist(edit);

    if (!result.ok) {
      if (
        result.error === "conflict" &&
        !result.library.pools.some((item) => item.id === activePool?.id)
      )
        setActivePool(null);

      return;
    }

    setName("");
    setActivePool(result.library.pools.find((item) => item.id === result.id) ?? null);
  };

  const loadBag = (bag: LibraryBag) => {
    if (hasGame && !window.confirm(t("ui.newBag"))) return;
    const result = send(loadBagPatch(state, bag, t("scriptCustom")));

    if (result.status !== "allowed") {
      setError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setActiveBag(bag);
    setActivePool(null);
    setName(bag.name);
    setOpen(false);
    onLoaded("bag");
  };

  const loadPool = (pool: LibraryPool) => {
    if (hasGame && !window.confirm(t("ui.changeScript"))) return;
    const result = send(loadPoolPatch(state, pool));

    if (result.status !== "allowed") {
      setError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setActivePool(pool);
    setActiveBag(null);
    setName(pool.name);
    setOpen(false);
    onLoaded("pool");
  };

  const exportLibrary = () => {
    const current = ports.library.read(library);

    if (!current.ok) {
      setError(t("bag.saveFailed"));

      return;
    }

    const text = ports.library.export(current.library);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "grimoria-library.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const importLibrary = async (selected: File) => {
    cancelImport();
    const request = new AbortController();
    importing.current = request;

    try {
      const text = await selected.text();

      if (request.signal.aborted) return;
      const parsed = ports.library.parse(text);

      if (!parsed.ok) {
        setError(t(parsed.error === "capacity" ? "bag.importCapacity" : "bag.importFail"));

        return;
      }

      const imported = await persist({
        type: "replace",
        library: parsed.library,
        signal: request.signal,
      });

      if (imported.ok && !request.signal.aborted) {
        setActiveBag(null);
        setActivePool(null);
      }
    } catch {
      if (!request.signal.aborted) setError(t("bag.importFail"));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      trigger={
        <Button variant="secondary" data-setup-act="library-open">
          {t("bag.library")}
        </Button>
      }
      title={t("bag.library")}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="secondary" data-setup-act="export-library" onClick={exportLibrary}>
            {t("export")}
          </Button>
          <Button
            variant="secondary"
            data-setup-act="import-library"
            onClick={() => file.current?.click()}
          >
            {t("import")}
          </Button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            data-setup-library-file=""
            hidden
            onChange={(event) => {
              const input = event.currentTarget;
              const selected = input.files?.[0];

              if (!selected) return;
              input.value = "";
              void importLibrary(selected);
            }}
          />
          <Button onClick={() => changeOpen(false)}>{t("close")}</Button>
        </>
      }
    >
      <div className="pt-setup-library">
        <div className="pt-setup-library-save">
          <Field id="pt-library-name" label={t("bag.name")}>
            <input
              type="text"
              data-setup-library-name=""
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Button variant="primary" data-setup-act="save-bag" onClick={() => void saveBag()}>
            {t("bag.saveBag")}
          </Button>
          {isCustom ? (
            <Button data-setup-act="save-pool" onClick={() => void savePool()}>
              {t("bag.savePool")}
            </Button>
          ) : null}
        </div>
        {error ? (
          <p className="pt-setup-alert" role="alert" data-setup-library-error="">
            {error}
          </p>
        ) : null}
        <section>
          <h3>{t("bag.savedBags")}</h3>
          {library.bags.length ? (
            library.bags.map((bag) => (
              <div className="pt-setup-library-row" key={bag.id}>
                <span>
                  <b>{bag.name}</b>
                  <small>
                    {bag.roles.length} {t("players")}
                  </small>
                </span>
                <Button data-setup-load-bag={bag.id} onClick={() => loadBag(bag)}>
                  {t("bag.load")}
                </Button>
                <Button
                  variant="danger"
                  data-setup-delete-bag={bag.id}
                  onClick={() => {
                    setActiveBag((current) => (current?.id === bag.id ? null : current));
                    void persist({ type: "removeBag", id: bag.id });
                  }}
                >
                  {t("bag.delete")}
                </Button>
              </div>
            ))
          ) : (
            <p className="pt-setup-note">{t("bag.libraryEmpty")}</p>
          )}
        </section>
        <section>
          <h3>{t("bag.savedPools")}</h3>
          {library.pools.length ? (
            library.pools.map((pool) => (
              <div className="pt-setup-library-row" key={pool.id}>
                <span>
                  <b>{pool.name}</b>
                  <small>
                    {pool.roles.length} {ports.strings.roleCount(pool.roles.length)}
                  </small>
                </span>
                <Button data-setup-load-pool={pool.id} onClick={() => loadPool(pool)}>
                  {t("bag.load")}
                </Button>
                <Button
                  variant="danger"
                  data-setup-delete-pool={pool.id}
                  onClick={() => {
                    setActivePool((current) => (current?.id === pool.id ? null : current));
                    void persist({ type: "removePool", id: pool.id });
                  }}
                >
                  {t("bag.delete")}
                </Button>
              </div>
            ))
          ) : (
            <p className="pt-setup-note">{t("bag.libraryEmpty")}</p>
          )}
        </section>
      </div>
    </Dialog>
  );
}

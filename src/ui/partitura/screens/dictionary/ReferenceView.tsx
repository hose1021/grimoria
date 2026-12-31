import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { RoleFacts } from "../../../../application/reference/role-facts.ts";
import type { Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { scriptNightOrder } from "../../../script-night.ts";
import { helpRoleName } from "../../../screens/help-content.ts";
import { useGame } from "../../../store/use-game.ts";
import { buttonClassName, Button, Dialog, DialogClose, Field } from "../../components/index.ts";
import { inline } from "../../../screens/reference/inline.tsx";
import {
  loadReference,
  referenceFile,
  type ReferenceDataset,
  type ReferenceEntry,
  type ReferenceRule,
} from "../../../screens/reference/data.ts";
import {
  AL_VS_AL,
  REFERENCE_FILTERS,
  referenceEditionLabel,
  referenceRoleEditionLabel,
  targetKey,
  tokenText,
  usesKey,
} from "../../../screens/reference/presentation.ts";
import { DictionaryFooter, RoleToken } from "./parts.tsx";
import { OrderPanels } from "./OrderPanels.tsx";
import {
  REFERENCE_SUPPORT_FILTERS,
  REFERENCE_TEAM_FILTERS,
  filterReferenceCards,
  referenceRoster,
  referenceSupport,
  supportLabelKey,
} from "./reference-catalog.ts";

const CODE_CLASS = "pt-inline-code";

const TEAM_FILTER_KEYS: Record<(typeof REFERENCE_TEAM_FILTERS)[number], string> = {
  all: "partitura.teamFilterAll",
  townsfolk: "partitura.teamFilterTownsfolk",
  outsider: "partitura.teamFilterOutsider",
  minion: "partitura.teamFilterMinion",
  demon: "partitura.teamFilterDemon",
  traveller: "partitura.teamFilterTraveller",
  fabled: "partitura.teamFilterFabled",
};

export interface ReferenceViewProps {
  ports: ShellPorts;
  roleId: string | null;
  tab: "roles" | "order";
  query: string;
  onQuery: (value: string) => void;
  edition: string;
  onEdition: (value: string) => void;
  team: string;
  onTeam: (value: string) => void;
  support: string;
  onSupport: (value: string) => void;
}

export function ReferenceView(props: ReferenceViewProps) {
  const { ports, roleId, tab } = props;
  const lang = ports.locale.current();

  if (roleId === null)
    return tab === "order" ? (
      <ReferenceOrder ports={ports} />
    ) : (
      <ReferenceIndex {...props} lang={lang} />
    );

  const role = ports.roles.byId(roleId);

  if (!role) return <ReferenceMissing ports={ports} roleId={roleId} />;

  return <ReferenceDetail key={lang} ports={ports} role={role} lang={lang} />;
}

function useReferenceDataset(ports: ShellPorts, lang: string) {
  const [dataset, setDataset] = useState<ReferenceDataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    setDataset(null);
    const file = referenceFile(lang);
    loadReference(ports.assets.url("assets/data/" + file))
      .then((next) => {
        if (alive) setDataset(next);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });

    return () => {
      alive = false;
    };
  }, [ports, lang, attempt]);

  return { dataset, failed, retry: () => setAttempt((value) => value + 1) };
}

function ReferenceMissing({ ports, roleId }: { ports: ShellPorts; roleId: string }) {
  const t = ports.strings.t;

  return (
    <div className="pt-dict-body" data-reference-missing="">
      <header className="pt-dict-head">
        <p className="pt-kicker">{t("referenceNav")}</p>
        <h1 className="pt-dict-title">{t("referenceNotFound")}</h1>
      </header>
      <div className="pt-dict-card">
        <a className="pt-back" href={ports.router.path("reference")}>
          ← {t("referenceBack")}
        </a>
        <p className="pt-ref-missing-id">{roleId}</p>
      </div>
      <DictionaryFooter ports={ports} />
    </div>
  );
}

function ReferenceIndex({
  ports,
  query,
  onQuery,
  edition,
  onEdition,
  team,
  onTeam,
  support,
  onSupport,
  lang,
}: ReferenceViewProps & { lang: string }) {
  const t = ports.strings.t;
  const searchId = useId();
  const supportId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const { state } = useGame(ports.game);
  const { dataset } = useReferenceDataset(ports, lang);

  const englishNames = useMemo(
    () =>
      new Map(Object.entries(dataset?.roles ?? {}).map(([id, entry]) => [id, entry.name] as const)),
    [dataset],
  );

  const selectedRole = selectedId ? ports.roles.byId(selectedId) : null;
  const total = useMemo(() => referenceRoster(ports.roles.all()).length, [ports]);

  const roles = useMemo(
    () =>
      filterReferenceCards(ports.roles.all(), {
        query,
        team,
        support,
        edition,
        lang,
        englishNames,
      }),
    [ports, query, team, support, edition, lang, englishNames],
  );

  const reset = () => {
    onQuery("");
    onTeam("all");
    onSupport("all");
    onEdition("all");
  };

  return (
    <div className="pt-dict-body" data-reference-index="">
      <div className="pt-ref-controls">
        <Field id={searchId} label={t("partitura.referenceSearch")} className="pt-ref-search">
          <input
            type="search"
            value={query}
            placeholder={t("partitura.referenceSearchPlaceholder")}
            autoComplete="off"
            onChange={(event) => onQuery(event.target.value)}
          />
        </Field>
        <div className="pt-ref-filter-row" role="group" aria-label={t("partitura.teamFilterLabel")}>
          {REFERENCE_TEAM_FILTERS.map((id) => {
            const selected = id === team;

            return (
              <button
                key={id}
                type="button"
                data-ref-team={id}
                aria-pressed={selected}
                className={buttonClassName(selected ? "primary" : "secondary", false, "pt-chip")}
                onClick={() => onTeam(id)}
              >
                {t(TEAM_FILTER_KEYS[id])}
              </button>
            );
          })}
        </div>
        <Field id={supportId} label={t("partitura.supportFilter")} className="pt-ref-support">
          <select
            value={support}
            data-ref-support=""
            onChange={(event) => onSupport(event.target.value)}
          >
            {REFERENCE_SUPPORT_FILTERS.map((id) => (
              <option key={id} value={id}>
                {id === "all" ? t("partitura.supportAll") : t(supportLabelKey(id))}
              </option>
            ))}
          </select>
        </Field>
        <div className="pt-ref-editions" role="group" aria-label={t("sheetScenario")}>
          {REFERENCE_FILTERS.map((id) => {
            const selected = id === edition;

            return (
              <button
                key={id}
                type="button"
                data-ref-edition={id}
                aria-pressed={selected}
                className={buttonClassName(selected ? "primary" : "secondary", false, "pt-chip")}
                onClick={() => onEdition(id)}
              >
                {id === "all" ? t("sheetScenarioAll") : referenceEditionLabel(id, t)}
              </button>
            );
          })}
        </div>
      </div>
      {edition === "alvsal" ? (
        <p className="pt-ref-summary" data-reference-summary="">
          {AL_VS_AL.name} · {AL_VS_AL.author} · {AL_VS_AL.roles.length}{" "}
          {ports.strings.roleCount(AL_VS_AL.roles.length)}
        </p>
      ) : null}
      <p className="pt-result-count" role="status" data-reference-count="">
        {t("partitura.referenceFound", { found: roles.length, total })}
      </p>
      {roles.length ? (
        <ul className="pt-ref-grid" data-reference-grid="">
          {roles.map((role) => {
            const roleSupportLevel = referenceSupport(role);
            const image = ports.roles.image(role);

            return (
              <li key={role.id}>
                <button
                  type="button"
                  className="pt-ref-card"
                  data-reference-role={role.id}
                  data-reference-support={roleSupportLevel}
                  onClick={(event) => {
                    triggerRef.current = event.currentTarget;
                    setSelectedId(role.id);
                  }}
                >
                  <span className="pt-ref-thumb" aria-hidden="true">
                    {image ? (
                      <img
                        src={image}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    ) : null}
                  </span>
                  <span className="pt-ref-card-main">
                    <span className="pt-ref-card-name">{role.name}</span>
                    <span className="pt-ref-card-en">{englishNames.get(role.id) ?? role.id}</span>
                  </span>
                  <span className={`pt-team-pill pt-team-pill--${role.team}`}>
                    {ports.strings.teamText(role.team)}
                  </span>
                  <span className={`pt-panel-tag pt-support-${roleSupportLevel}`}>
                    {t(supportLabelKey(roleSupportLevel))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="pt-empty-state" data-reference-empty="">
          <p>
            <strong>{t("referenceNoMatch")}</strong>
          </p>
          <p className="pt-small">{t("partitura.referenceNoMatchHint")}</p>
          <Button onClick={reset}>{t("referenceReset")}</Button>
        </div>
      )}
      {selectedRole ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelectedId(null);
          }}
          trigger={<span hidden data-reference-dialog-anchor="" />}
          title={selectedRole.name}
          closeLabel={t("close")}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
          footer={
            <>
              <a
                className={buttonClassName("secondary")}
                data-reference-full={selectedRole.id}
                href={ports.router.path("reference/" + selectedRole.id)}
              >
                {t("partitura.referenceFull")}
              </a>
              <DialogClose>
                <Button>{t("close")}</Button>
              </DialogClose>
            </>
          }
        >
          <div
            className="pt-role-detail"
            data-reference-detail={selectedRole.id}
            data-reference-dialog={selectedRole.id}
          >
            <span className="pt-role-detail-art" aria-hidden="true">
              <img
                src={ports.roles.image(selectedRole)}
                alt=""
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            </span>
            <div className="pt-role-detail-copy">
              <p className="pt-role-detail-en">
                {englishNames.get(selectedRole.id) ?? selectedRole.id}
              </p>
              <div className="pt-ref-badges">
                <span className={`pt-team-pill pt-team-pill--${selectedRole.team}`}>
                  {ports.strings.teamText(selectedRole.team)}
                </span>
                <span
                  className={`pt-panel-tag pt-support-${referenceSupport(selectedRole)}`}
                  data-reference-support={referenceSupport(selectedRole)}
                >
                  {t(supportLabelKey(referenceSupport(selectedRole)))}
                </span>
                <span className="pt-panel-tag">{referenceRoleEditionLabel(selectedRole, t)}</span>
              </div>
              <p className="pt-ref-ability">{selectedRole.ability ?? ""}</p>
              <p className="pt-role-detail-pos" data-reference-night-pos="">
                {(() => {
                  const first = scriptNightOrder(state.script, 1).indexOf(selectedRole.id);
                  const other = scriptNightOrder(state.script, 2).indexOf(selectedRole.id);

                  const parts = [
                    first >= 0 ? t("partitura.roleFirstNightRank", { n: first + 1 }) : "",
                    other >= 0 ? t("partitura.roleOtherNightRank", { n: other + 1 }) : "",
                  ].filter(Boolean);

                  return parts.length
                    ? parts.join(" ") + " " + t("partitura.roleNightRankNote")
                    : t("partitura.roleNightRankNone");
                })()}
              </p>
            </div>
          </div>
        </Dialog>
      ) : null}
      <DictionaryFooter ports={ports} />
    </div>
  );
}

function ReferenceOrder({ ports }: { ports: ShellPorts }) {
  const { state } = useGame(ports.game);
  const t = ports.strings.t;
  const scriptName = state.script?.name ?? t("sheetScenarioTb");
  const systemTokens = { minioninfo: true, demoninfo: true, info: true };

  const groups = (
    [
      ["firstNightList", scriptNightOrder(state.script, 1)],
      ["otherNightList", scriptNightOrder(state.script, 2)],
    ] as const
  ).map(([titleKey, sequence]) => ({
    key: titleKey,
    title: t(titleKey),
    steps: sequence
      .filter((id) => !(id in systemTokens))
      .map((id) => {
        const role = ports.roles.byId(id);

        return {
          id,
          label: helpRoleName(id, state.script, ports.roles.byId, t),
          support: role ? referenceSupport(role) : null,
        };
      }),
  }));

  return (
    <div className="pt-dict-body" data-reference-order="">
      <p className="pt-room-sub">{t("partitura.referenceOrderLead", { script: scriptName })}</p>
      <OrderPanels ports={ports} groups={groups} />
      <DictionaryFooter ports={ports} />
    </div>
  );
}

function ReferenceDetail({ ports, role, lang }: { ports: ShellPorts; role: Role; lang: string }) {
  const t = ports.strings.t;
  const { dataset, failed, retry } = useReferenceDataset(ports, lang);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [role.id]);

  const entry = dataset?.roles[role.id];
  const facts = ports.reference.facts(role.id);
  const scenario = referenceRoleEditionLabel(role, t);
  const support = referenceSupport(role);

  return (
    <div className="pt-dict-body" data-reference-detail={role.id}>
      <div className="pt-ref-top">
        <a className="pt-back" href={ports.router.path("reference")}>
          ← {t("referenceBack")}
        </a>
      </div>
      <article className="pt-dict-card pt-ref-card">
        <header className="pt-ref-head">
          <RoleToken ports={ports} role={role} size="lg" />
          <div className="pt-ref-head-copy">
            <h1 className="pt-ref-title">{role.name}</h1>
            <p className="pt-ref-meta">
              {entry?.name ?? role.id} · {scenario}
            </p>
            <div className="pt-ref-badges">
              <span className={`pt-team-pill pt-team-pill--${role.team}`}>
                {ports.strings.teamText(role.team)}
              </span>
              <span
                className={`pt-panel-tag pt-support-${support}`}
                data-reference-support={support}
              >
                {t(supportLabelKey(support))}
              </span>
            </div>
          </div>
        </header>
        <DetailSection title={t("referenceAbility")}>
          <p className="pt-ref-ability">{role.ability}</p>
          {role.firstNight == null && role.otherNight != null ? (
            <p className="pt-ref-note">* {t("referenceOtherNightsOnly")}</p>
          ) : null}
          {role.firstNight != null && role.otherNight == null ? (
            <p className="pt-ref-note">* {t("referenceFirstNightOnly")}</p>
          ) : null}
        </DetailSection>
        {entry ? (
          <>
            <BasicInformation role={role} entry={entry} facts={facts} ports={ports} />
            <DetailSection title={t("referenceHowToRun")}>
              <HowToRun rules={entry.rules} notes={facts?.noteKeys ?? []} ports={ports} />
            </DetailSection>
            <DetailSection title={t("referenceClarifications")}>
              <EngineBehavior rules={entry.rules} ports={ports} />
            </DetailSection>
            <DetailSection title={t("referenceSpecial")}>
              <SpecialConditions role={role} facts={facts} entry={entry} ports={ports} />
            </DetailSection>
            <DetailSection title={t("referenceInteractions")}>
              <Interactions entry={entry} ports={ports} />
            </DetailSection>
            <DetailSection title={t("referenceExamples")}>
              <Examples rules={entry.rules} />
            </DetailSection>
            <QuickReference role={role} facts={facts} entry={entry} ports={ports} />
            <Sources entry={entry} lang={lang} ports={ports} />
          </>
        ) : (
          <div className="pt-ref-state" role="status">
            {failed ? t("referenceLoadFailed") : dataset ? t("referenceNone") : t("screenLoading")}
            {failed ? <Button onClick={retry}>{t("retry")}</Button> : null}
          </div>
        )}
      </article>
      <DictionaryFooter ports={ports} />
    </div>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pt-ref-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function InfoRows({
  rows,
  header,
}: {
  rows: ReadonlyArray<readonly [string, string]>;
  header?: readonly [string, string];
}) {
  return (
    <dl className="pt-info">
      {header ? (
        <div className="pt-info-row pt-info-row--head">
          <dt>{header[0]}</dt>
          <dd>{header[1]}</dd>
        </div>
      ) : null}
      {rows.map(([label, value]) => (
        <div key={label} className="pt-info-row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function BasicInformation({
  role,
  entry,
  facts,
  ports,
}: {
  role: Role;
  entry: ReferenceEntry;
  facts: RoleFacts | null;
  ports: ShellPorts;
}) {
  const t = ports.strings.t;

  const tokens = Array.isArray(role.reminders)
    ? role.reminders.filter((token): token is string => typeof token === "string")
    : [];

  const rows: Array<[string, string]> = [
    [t("referenceSetup"), role.setup === true ? t("referenceYes") : t("referenceNo")],
    [t("referenceFirstWake"), role.firstNight != null ? t("referenceYes") : t("referenceNo")],
    [t("referenceOtherWake"), role.otherNight != null ? t("referenceYes") : t("referenceNo")],
    [t("referenceUses"), t(usesKey(entry.ability))],
    [t("referenceTarget"), t(targetKey(facts?.target))],
    [t("referenceTokens"), tokenText(tokens)],
  ];

  return (
    <DetailSection title={t("referenceBasic")}>
      <InfoRows rows={rows} header={[t("referenceParam"), t("referenceValue")]} />
    </DetailSection>
  );
}

function HowToRun({
  rules,
  notes,
  ports,
}: {
  rules: readonly ReferenceRule[];
  notes: readonly string[];
  ports: ShellPorts;
}) {
  const t = ports.strings.t;

  if (notes.length === 0 && rules.length === 0) return <p className="pt-ref-empty">—</p>;

  return (
    <div className="pt-ref-stack">
      {notes.map((key) => (
        <p key={key} className="pt-ref-note-box">
          {t(key)}
        </p>
      ))}
      {rules.map((rule) => (
        <div key={rule.id}>
          <p className="pt-ref-when">{rule.when}</p>
          <p className="pt-ref-text">{inline(rule.decision, CODE_CLASS)}</p>
        </div>
      ))}
    </div>
  );
}

function EngineBehavior({ rules, ports }: { rules: readonly ReferenceRule[]; ports: ShellPorts }) {
  const t = ports.strings.t;

  if (rules.length === 0) return <p className="pt-ref-empty">—</p>;

  return (
    <ul className="pt-ref-rules">
      {rules.map((rule) => (
        <li key={rule.id}>
          <p className="pt-ref-rule-id">
            {rule.id} ·{" "}
            {rule.status === "verified" ? t("referenceStatusVerified") : t("referenceStatusHost")}
          </p>
          <p className="pt-ref-text">{inline(rule.behavior, CODE_CLASS)}</p>
        </li>
      ))}
    </ul>
  );
}

function Bullets({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <p className="pt-ref-empty">—</p>;

  return (
    <ul className="pt-bullets">
      {items.map((item, index) => (
        <li key={index}>
          <span aria-hidden="true" className="pt-bullet-mark">
            ·
          </span>
          <span>{inline(item, CODE_CLASS)}</span>
        </li>
      ))}
    </ul>
  );
}

function SpecialConditions({
  role,
  facts,
  entry,
  ports,
}: {
  role: Role;
  facts: RoleFacts | null;
  entry: ReferenceEntry;
  ports: ShellPorts;
}) {
  const t = ports.strings.t;
  const conditions: string[] = [];
  const ability = entry.ability;
  conditions.push(role.setup === true ? t("referenceSetupEffect") : t("referenceNoSetupEffect"));

  if (role.firstNight != null && role.otherNight == null) conditions.push(t("referenceWakesFirst"));
  else if (role.firstNight == null && role.otherNight != null)
    conditions.push(t("referenceWakesOther"));
  else if (role.firstNight == null && role.otherNight == null)
    conditions.push(t("referenceDoesNotWake"));

  if (usesKey(ability) === "referenceOncePerGame") conditions.push(t("referenceOncePerGameNote"));

  if (facts?.optional) conditions.push(t("referenceOptional"));

  if (facts?.canKill) conditions.push(t("referenceKills"));

  if (facts?.canResurrect) conditions.push(t("referenceResurrects"));

  if (facts?.registersToStoryteller) conditions.push(t("referenceRegistration"));
  const verified = entry.rules.filter((rule) => rule.status === "verified").length;
  const host = entry.rules.filter((rule) => rule.status === "host-choice").length;

  if (verified > 0) conditions.push(t("referenceVerifiedCount", { count: verified }));

  if (host > 0) conditions.push(t("referenceHostCount", { count: host }));

  return <Bullets items={conditions} />;
}

function Interactions({ entry, ports }: { entry: ReferenceEntry; ports: ShellPorts }) {
  const t = ports.strings.t;

  if (entry.interactions.length === 0)
    return <p className="pt-ref-empty">{t("referenceNoInteractions")}</p>;

  return (
    <ul className="pt-ref-interactions">
      {entry.interactions.map((jinx) => {
        const other = ports.roles.byId(jinx.roleId);

        if (!other) return null;

        return (
          <li key={jinx.roleId}>
            <RoleToken ports={ports} role={other} />
            <div className="pt-ref-interaction-copy">
              <a href={ports.router.path("reference/" + other.id)}>{other.name}</a>
              <p>{inline(jinx.reason, CODE_CLASS)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Examples({ rules }: { rules: readonly ReferenceRule[] }) {
  const items = rules.flatMap((rule) => rule.examples).slice(0, 6);

  if (items.length === 0) return <p className="pt-ref-empty">—</p>;

  return (
    <div className="pt-ref-stack">
      {items.map((item, index) => (
        <div key={index} className="pt-ref-example">
          {inline(item, CODE_CLASS)}
        </div>
      ))}
    </div>
  );
}

function QuickReference({
  role,
  facts,
  entry,
  ports,
}: {
  role: Role;
  facts: RoleFacts | null;
  entry: ReferenceEntry;
  ports: ShellPorts;
}) {
  const t = ports.strings.t;
  const ability = entry.ability;

  const tokens = Array.isArray(role.reminders)
    ? role.reminders.filter((token): token is string => typeof token === "string")
    : [];

  const verified = entry.rules.filter((rule) => rule.status === "verified").length;

  const rows: Array<[string, string]> = [
    [t("referenceFirstNightOrder"), role.firstNight != null ? `#${role.firstNight}` : "—"],
    [t("referenceOtherNightOrder"), role.otherNight != null ? `#${role.otherNight}` : "—"],
    [t("referenceTarget"), t(targetKey(facts?.target))],
    [t("referenceUses"), t(usesKey(ability))],
    [t("referenceTokens"), tokenText(tokens)],
    [t("referenceRulesVerified"), `${verified} / ${entry.rules.length}`],
  ];

  return (
    <DetailSection title={t("referenceQuick")}>
      <InfoRows rows={rows} />
    </DetailSection>
  );
}

function Sources({
  entry,
  lang,
  ports,
}: {
  entry: ReferenceEntry;
  lang: string;
  ports: ShellPorts;
}) {
  const t = ports.strings.t;

  return (
    <DetailSection title={t("referenceSources")}>
      <div className="pt-ref-stack">
        <p className="pt-ref-meta">{entry.rules.map((rule) => rule.id).join(" · ")}</p>
        <a className="pt-ref-source-link" href={entry.url} target="_blank" rel="noreferrer">
          {entry.name} · {t("referencePinned")} r{entry.oldid}
        </a>
      </div>
      {lang !== "en" ? <p className="pt-ref-note">{t("referenceTranslationNote")}</p> : null}
    </DetailSection>
  );
}

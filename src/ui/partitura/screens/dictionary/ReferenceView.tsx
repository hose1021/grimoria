import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { RoleFacts } from "../../../../application/reference/role-facts.ts";
import type { Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { buttonClassName, Button, Field } from "../../components/index.ts";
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
  filterReferenceRoles,
  groupReferenceRoles,
  referenceEditionLabel,
  referenceRoleEditionLabel,
  targetKey,
  tokenText,
  usesKey,
} from "../../../screens/reference/presentation.ts";
import { DictionaryFooter, RoleToken, teamDotClass } from "./parts.tsx";

const CODE_CLASS = "pt-inline-code";

export interface ReferenceViewProps {
  ports: ShellPorts;
  roleId: string | null;
  query: string;
  onQuery: (value: string) => void;
  edition: string;
  onEdition: (value: string) => void;
}

export function ReferenceView(props: ReferenceViewProps) {
  const { ports, roleId } = props;
  const lang = ports.locale.current();

  if (roleId === null) return <ReferenceIndex {...props} lang={lang} />;

  const role = ports.roles.byId(roleId);

  if (!role) return <ReferenceMissing ports={ports} roleId={roleId} />;

  return <ReferenceDetail key={lang} ports={ports} role={role} lang={lang} />;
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
  lang,
}: ReferenceViewProps & { lang: string }) {
  const t = ports.strings.t;
  const searchId = useId();

  const roles = useMemo(
    () => filterReferenceRoles(ports.roles.all(), query, edition, lang),
    [ports, query, edition, lang],
  );

  const grouped = groupReferenceRoles(roles, edition, lang);

  return (
    <div className="pt-dict-body" data-reference-index="">
      <header className="pt-dict-head">
        <p className="pt-kicker">{t("partitura.navDictionary")}</p>
        <h1 className="pt-dict-title">{t("referenceTitle")}</h1>
        <p className="pt-dict-lead">{t("referenceIntro")}</p>
      </header>
      <div className="pt-ref-controls">
        <Field id={searchId} label={t("referenceFilter")} className="pt-ref-search">
          <input
            type="search"
            value={query}
            placeholder={t("referenceFilter")}
            onChange={(event) => onQuery(event.target.value)}
          />
        </Field>
        <div className="pt-ref-editions" role="group" aria-label={t("scriptOfficial")}>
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
      {grouped.map(({ key, roles: group }) =>
        group.length ? (
          <section key={key} className="pt-ref-group" aria-labelledby={"pt-ref-group-" + key}>
            <h2 id={"pt-ref-group-" + key} className="pt-dict-subtitle">
              {referenceEditionLabel(key, t)}
            </h2>
            <ul className="pt-ref-list">
              {group.map((role) => (
                <li key={role.id}>
                  <a
                    className="pt-ref-role"
                    data-reference-role={role.id}
                    href={ports.router.path("reference/" + role.id)}
                  >
                    <RoleToken ports={ports} role={role} />
                    <span className="pt-ref-role-copy">
                      <span className="pt-ref-role-name">{role.name}</span>
                      <span className="pt-ref-role-team">
                        <span aria-hidden="true" className={teamDotClass(role.team)} />
                        {ports.strings.teamText(role.team)}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {roles.length === 0 ? (
        <div className="pt-dict-empty" data-reference-empty="">
          <p role="status" className="pt-dict-empty-text">
            {t("referenceNoMatch")}
          </p>
          <Button
            onClick={() => {
              onQuery("");
              onEdition("all");
            }}
          >
            {t("referenceReset")}
          </Button>
        </div>
      ) : null}
      <DictionaryFooter ports={ports} />
    </div>
  );
}

function ReferenceDetail({ ports, role, lang }: { ports: ShellPorts; role: Role; lang: string }) {
  const t = ports.strings.t;
  const [dataset, setDataset] = useState<ReferenceDataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [role.id]);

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

  const entry = dataset?.roles[role.id];
  const facts = ports.reference.facts(role.id);
  const scenario = referenceRoleEditionLabel(role, t);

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
            <p className="pt-ref-team">{ports.strings.teamText(role.team)}</p>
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
            {failed ? (
              <Button
                onClick={() => {
                  setFailed(false);
                  setAttempt((value) => value + 1);
                }}
              >
                {t("retry")}
              </Button>
            ) : null}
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

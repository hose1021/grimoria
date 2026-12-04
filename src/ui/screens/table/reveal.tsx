// The private reveal surface. One ordered list of parts is shown to one
// recipient; a part whose role or player no longer resolves renders nothing,
// and no part reads game state other than the seat and role it names.
import { useState } from "react";
import { PLACARDS } from "../../../core/model/reveal.ts";
import type { PlacardId, PrivateReveal, RevealPart } from "../../../core/model/reveal.ts";
import type { Alignment, GameState } from "../../../core/model/types.ts";
import { orderedPlayers, playerById } from "../../../core/model/state.ts";
import { tableProjection } from "../../../application/read-models/table.ts";
import { displayName } from "./helpers.ts";
import { PlayerCardShell, RoleToken } from "./parts.tsx";
import type { ViewPorts } from "./parts.tsx";
import { ShellDialog } from "./dialog-shell.tsx";
import { FIELD_BOX, INLINE, MUTED } from "./styles.ts";
import type { TableView } from "./view.ts";

// A thumbs-up, flipped for evil; the alignment card is the one glyph the
// recipient reads at a glance.
const THUMB_UP = [
  "M7 10v12",
  "M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z",
];

export function RevealParts({
  reveal,
  state,
  ports,
}: {
  reveal: PrivateReveal;
  state: GameState;
  ports: ViewPorts;
}) {
  const t = ports.strings.t;
  return (
    <div className="grid justify-items-center gap-2" data-reveal-card>
      {reveal.parts.map((part, index) => {
        if (part.kind === "placard") {
          return (
            <p
              key={index}
              className="m-0 font-role text-[22px] leading-tight"
              data-reveal-part="placard"
              data-reveal-placard={part.placard}
            >
              {t("reveal.placard." + part.placard)}
            </p>
          );
        }
        if (part.kind === "alignment") {
          const evil = part.alignment === "evil";
          return (
            <div
              key={index}
              className="grid justify-items-center gap-1"
              data-reveal-part="alignment"
              data-reveal-alignment={part.alignment}
            >
              <svg
                className={`size-16 ${evil ? "rotate-180" : ""}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {THUMB_UP.map((d) => (
                  <path key={d} d={d} />
                ))}
              </svg>
              <span className="text-[15px] font-semibold">{t(part.alignment)}</span>
            </div>
          );
        }
        if (part.kind === "role") {
          if (!ports.roles.byId(part.roleId)) return null;
          return (
            <span key={index} data-reveal-part="role">
              <RoleToken id={part.roleId} ports={ports} />
            </span>
          );
        }
        const player = playerById(state, part.playerId);
        if (!player) return null;
        return (
          <p key={index} className="m-0 text-[15px] leading-[1.4]" data-reveal-part="player">
            {t("seat")} {player.seat} · {displayName(player, t)}
          </p>
        );
      })}
    </div>
  );
}

export function RevealCard({ view }: { view: TableView }) {
  const { state, drafts, ports, actions } = view;
  const t = ports.strings.t;
  const reveal = drafts.reveal;
  if (!reveal || !reveal.parts.length) return null;
  return (
    <PlayerCardShell
      label={t("reveal.title")}
      closeLabel={t("hideCard")}
      onClose={actions.closeOverlay}
    >
      <RevealParts reveal={reveal} state={state} ports={ports} />
    </PlayerCardShell>
  );
}

export function RevealPicker({ view }: { view: TableView }) {
  const { state, ports, actions } = view;
  const t = ports.strings.t;
  const [placard, setPlacard] = useState<PlacardId | "">("");
  const [roleId, setRoleId] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [alignment, setAlignment] = useState<Alignment | "">("");
  const [recipientId, setRecipientId] = useState(() => tableProjection(state).step?.actorId ?? "");

  const players = orderedPlayers(state);
  const roles = [...ports.roles.all()].sort((a, b) => a.name.localeCompare(b.name));

  const parts: RevealPart[] = [];
  if (placard) parts.push({ kind: "placard", placard });
  if (alignment) parts.push({ kind: "alignment", alignment });
  if (roleId) parts.push({ kind: "role", roleId });
  if (playerId) parts.push({ kind: "player", playerId });

  return (
    <ShellDialog
      open
      onClose={actions.closeOverlay}
      title={t("reveal.title")}
      closeLabel={t("close")}
    >
      <div className="grid gap-2" data-reveal-picker>
        <label className={FIELD_BOX}>
          <span className="label">{t("reveal.placard")}</span>
          <select
            className="field min-h-11"
            data-reveal-placard
            value={placard}
            onChange={(event) => setPlacard(event.target.value as PlacardId | "")}
          >
            <option value="">—</option>
            {PLACARDS.map((id) => (
              <option key={id} value={id}>
                {t("reveal.placard." + id)}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_BOX}>
          <span className="label">{t("reveal.role")}</span>
          <select
            className="field min-h-11"
            data-reveal-role
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
          >
            <option value="">—</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_BOX}>
          <span className="label">{t("reveal.player")}</span>
          <select
            className="field min-h-11"
            data-reveal-player
            value={playerId}
            onChange={(event) => setPlayerId(event.target.value)}
          >
            <option value="">—</option>
            {players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_BOX}>
          <span className="label">{t("reveal.recipient")}</span>
          <select
            className="field min-h-11"
            data-reveal-recipient
            value={recipientId}
            onChange={(event) => setRecipientId(event.target.value)}
          >
            <option value="">—</option>
            {players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_BOX}>
          <span className="label">{t("reveal.alignment")}</span>
          <select
            className="field min-h-11"
            data-reveal-alignment
            value={alignment}
            onChange={(event) => setAlignment(event.target.value as Alignment | "")}
          >
            <option value="">—</option>
            <option value="good">{t("good")}</option>
            <option value="evil">{t("evil")}</option>
          </select>
        </label>
        <div className={`${INLINE} mt-1`}>
          <button
            className="btn btn--accent min-h-11"
            type="button"
            data-act="reveal-show"
            disabled={!parts.length}
            onClick={() =>
              actions.showReveal({
                recipientId: recipientId || null,
                source: { kind: "manual" },
                parts,
              })
            }
          >
            {t("reveal.show")}
          </button>
          {parts.length ? null : <span className={MUTED}>{t("reveal.empty")}</span>}
        </div>
      </div>
    </ShellDialog>
  );
}

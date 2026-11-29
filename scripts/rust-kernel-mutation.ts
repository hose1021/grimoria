import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const COMMAND = join(ROOT, "crates/grimoria-domain/src/command.rs");

type Mutant = {
  name: string;
  test: string;
  from: string;
  to: string;
  replaceAll?: boolean;
};

const MUTANTS: Mutant[] = [
  {
    name: "incorrect fingerprint",
    test: "fingerprint_matches_the_legacy_canonical_bytes",
    from: `        (
            field_key("type"),
            Value::String(Wtf16::from_utf8(spec.name)),
        ),`,
    to: `        (
            field_key("type"),
            Value::String(Wtf16::from_utf8("corrupt")),
        ),`,
  },
  {
    name: "state mutation on rejection",
    test: "unsupported_state_rejects_without_mutating_the_state",
    from: `    if let Some(errors) = unsupported_state(state) {
        return unsupported(&prepared, errors);
    }
    let before = state.clone();`,
    to: `    if let Some(errors) = unsupported_state(state) {
        state.set_notes(&Wtf16::from_utf8("mutated"));
        return unsupported(&prepared, errors);
    }
    let before = state.clone();`,
  },
  {
    name: "broken idempotency",
    test: "duplicate_commands_are_idempotent_and_do_not_duplicate_journal_entries",
    from: "if let Some(stored) = stored_command(state, &prepared.id) {",
    to: "if let Some(stored) = None::<Stored> {",
    replaceAll: true,
  },
  {
    name: "journal corruption",
    test: "duplicate_commands_are_idempotent_and_do_not_duplicate_journal_entries",
    from: `        ("type", string(prepared.type_name)),
        ("payload", prepared.payload.clone()),`,
    to: `        ("type", string("corrupt")),
        ("payload", prepared.payload.clone()),`,
  },
  {
    name: "non-deterministic replay",
    test: "journal_replay_is_deterministic_and_preserves_events",
    from: `    *state = current;
    object(vec![
        ("ok", Value::Bool(true)),`,
    to: `    current.set(
        "kernelMutation",
        Value::Number(std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos() as f64),
    );
    *state = current;
    object(vec![
        ("ok", Value::Bool(true)),`,
  },
  {
    name: "incorrect event derivation",
    test: "events_come_from_the_isolated_draft",
    from: `("type", string("notes.changed")),`,
    to: `("type", string("notes.updated")),`,
  },
];

function run(cwd: string, test?: string) {
  const args = ["test", "-p", "grimoria-domain", "--", "--test-threads=1"];
  if (test) args.push(test);
  return spawnSync("cargo", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CARGO_TERM_COLOR: "never" },
  });
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "grimoria-kernel-mutation-"));
  cpSync(join(ROOT, "Cargo.toml"), join(dir, "Cargo.toml"));
  cpSync(join(ROOT, "Cargo.lock"), join(dir, "Cargo.lock"));
  cpSync(join(ROOT, "rust-toolchain.toml"), join(dir, "rust-toolchain.toml"));
  cpSync(join(ROOT, "crates"), join(dir, "crates"), { recursive: true });
  return dir;
}

const dir = workspace();
try {
  const baseline = run(dir);
  assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr);
  for (const mutant of MUTANTS) {
    cpSync(COMMAND, join(dir, "crates/grimoria-domain/src/command.rs"));
    const path = join(dir, "crates/grimoria-domain/src/command.rs");
    const source = readFileSync(path, "utf8");
    assert.ok(source.includes(mutant.from), `${mutant.name}: mutation anchor missing`);
    writeFileSync(
      path,
      mutant.replaceAll
        ? source.replaceAll(mutant.from, mutant.to)
        : source.replace(mutant.from, mutant.to),
    );
    const result = run(dir, mutant.test);
    assert.notEqual(result.status, 0, `${mutant.name}: targeted kernel test stayed green`);
    console.log(`[OK] ${mutant.name}: detected`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

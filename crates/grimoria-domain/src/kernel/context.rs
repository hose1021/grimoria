//! Deterministic execution context shared by command specs.

use grimoria_wire::Wtf16;

use crate::kernel::canonical::canonical_state_json;
use crate::state::State;

/// FNV-1a over UTF-16 units, matching the TypeScript `hashString`.
pub fn legacy_hash(text: &Wtf16) -> u32 {
    let mut hash = 2_166_136_261u32;
    for unit in text.as_code_units() {
        hash ^= u32::from(*unit);
        hash = hash.wrapping_mul(16_777_619);
    }
    hash
}

/// Mulberry32 seeded generator, matching the TypeScript engine.
#[derive(Clone, Debug)]
pub struct SeededRandom {
    value: u32,
}

impl SeededRandom {
    pub fn new(seed: u32) -> Self {
        Self { value: seed }
    }

    pub fn next_value(&mut self) -> f64 {
        self.value = self.value.wrapping_add(0x6d2b_79f5);
        let value = self.value;
        let mut t = (value ^ (value >> 15)).wrapping_mul(1 | value);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

/// Deterministic inputs for one command execution.
#[derive(Clone, Debug)]
pub struct ExecutionContext {
    pub id: Wtf16,
    pub at: Wtf16,
    pub ruleset_version: Wtf16,
    pub seed: u32,
    pub random: SeededRandom,
}

impl ExecutionContext {
    /// Builds the historical command context. The host seed is not part of the
    /// historical derivation: the seed comes from the command id, its legacy
    /// fingerprint and the canonical pre-command state.
    pub fn new(
        id: Wtf16,
        at: Wtf16,
        ruleset_version: Wtf16,
        fingerprint: &Wtf16,
        state: &State,
    ) -> Self {
        let seed = execution_seed(&id, fingerprint, state);
        Self {
            id,
            at,
            ruleset_version,
            seed,
            random: SeededRandom::new(seed),
        }
    }

    pub fn next_random(&mut self) -> f64 {
        self.random.next_value()
    }

    /// Draws one short base-36 id suffix, matching the TypeScript id factory.
    pub fn next_id_suffix(&mut self, length: usize) -> String {
        id_suffix_from(self.random.next_value(), length)
    }
}

/// Seed derived from command id, fingerprint and canonical state.
pub fn execution_seed(id: &Wtf16, fingerprint: &Wtf16, state: &State) -> u32 {
    let state_hash = legacy_hash(&Wtf16::from_utf8(&canonical_state_json(state)));
    let mut text = id.clone();
    text.push_unit(u16::from(b'|'));
    for unit in fingerprint.as_code_units() {
        text.push_unit(*unit);
    }
    text.push_unit(u16::from(b'|'));
    for digit in state_hash.to_string().bytes() {
        text.push_unit(u16::from(digit));
    }
    legacy_hash(&text)
}

/// First `length` fractional base-36 digits of a value in `[0, 1)`.
pub fn id_suffix_from(value: f64, length: usize) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if length == 0 {
        return String::new();
    }
    let precision = length.max(12);
    let mut remaining = value;
    let mut suffix = String::with_capacity(precision);
    for _ in 0..precision {
        remaining *= 36.0;
        let digit = remaining.floor().clamp(0.0, 35.0) as usize;
        suffix.push(DIGITS[digit] as char);
        remaining -= digit as f64;
    }
    while suffix.ends_with('0') {
        suffix.pop();
    }
    suffix.truncate(length);
    suffix
}

/// Volatile fields removed from domain equality.
pub const VOLATILE_FIELDS: [&str; 9] = [
    "storageError",
    "revision",
    "updatedAt",
    "createdAt",
    "applied",
    "journal",
    "migratedFrom",
    "log",
    "corrections",
];

pub fn is_volatile(field_name: &str) -> bool {
    VOLATILE_FIELDS.contains(&field_name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prng_matches_the_typescript_sequence() {
        let mut random = SeededRandom::new(12345);
        let values = [
            random.next_value(),
            random.next_value(),
            random.next_value(),
        ];
        assert_eq!(
            values,
            [0.9797282677609473, 0.3067522644996643, 0.484205421525985]
        );
    }

    #[test]
    fn hash_uses_utf16_units() {
        let text = Wtf16::from_code_units(vec![0x61, 0xD800]);
        assert_eq!(legacy_hash(&text), 744_466_500);
    }

    #[test]
    fn execution_seed_uses_the_fingerprint_and_canonical_state() {
        let state = State::parse(
            r#"{"v":4,"phase":"day","notes":"old","applied":{},"journal":{"base":null,"entries":[]},"unknown":{"10":1,"2":2}}"#,
        )
        .unwrap();
        let id = Wtf16::from_utf8("notes-1");
        let fingerprint = Wtf16::from_utf8(
            r#"{"payload":{"notes":"new"},"rulesetVersion":"tb-bmr-snv-2026-11-24","type":"setNotes"}"#,
        );
        assert_eq!(
            canonical_state_json(&state),
            r#"{"notes":"old","phase":"day","unknown":{"2":2,"10":1},"v":4}"#
        );
        assert_eq!(execution_seed(&id, &fingerprint, &state), 3_873_025_713);
    }

    #[test]
    fn execution_seed_preserves_a_lone_surrogate_id() {
        let state = State::parse(r#"{"v":4,"phase":"day","notes":"old"}"#).unwrap();
        let id = Wtf16::from_code_units(vec![0xD800]);
        let fingerprint = Wtf16::from_utf8(
            r#"{"payload":{"notes":"new"},"rulesetVersion":"tb-bmr-snv-2026-11-24","type":"setNotes"}"#,
        );
        assert_eq!(execution_seed(&id, &fingerprint, &state), 1_173_175_013);
    }

    #[test]
    fn id_suffix_matches_ecmascript_base36() {
        assert_eq!(id_suffix_from(0.0, 4), "");
        assert_eq!(id_suffix_from(0.25, 4), "9");
        assert_eq!(id_suffix_from(0.5, 4), "i");
        assert_eq!(id_suffix_from(0.75, 4), "r");
        assert_eq!(id_suffix_from(1.0 / 36.0, 4), "1");
        assert_eq!(id_suffix_from(0.1, 4), "3lll");
        assert_eq!(id_suffix_from(0.999_999_999_999_999_9, 8), "zzzzzzzz");
        let mut random = SeededRandom::new(12345);
        let suffixes: Vec<String> = (0..6)
            .map(|_| id_suffix_from(random.next_value(), 4))
            .collect();
        assert_eq!(suffixes, ["z9q7", "b1ju", "hfj3", "tg1j", "ic7w", "cibn"]);
        let mut random = SeededRandom::new(12345);
        let longer: Vec<String> = (0..6)
            .map(|_| id_suffix_from(random.next_value(), 5))
            .collect();
        assert_eq!(
            longer,
            ["z9q79", "b1ju0", "hfj36", "tg1jq", "ic7w1", "cibna"]
        );
    }
}

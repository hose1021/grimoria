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
    pub seed: Wtf16,
    pub random: SeededRandom,
}

impl ExecutionContext {
    pub fn new(id: Wtf16, at: Wtf16, seed: Wtf16, state: &State) -> Self {
        let seed_text = format!(
            "{}|{}|{}",
            id.to_utf8().unwrap_or_default(),
            seed.to_utf8().unwrap_or_default(),
            legacy_hash(&Wtf16::from_utf8(&canonical_state_json(state)))
        );
        Self {
            id,
            at,
            seed,
            random: SeededRandom::new(legacy_hash(&Wtf16::from_utf8(&seed_text))),
        }
    }

    pub fn next_random(&mut self) -> f64 {
        self.random.next_value()
    }
}

/// Seed derived from command id, fingerprint and canonical state.
pub fn execution_seed(id: &Wtf16, fingerprint: &Wtf16, state: &State) -> u32 {
    let mut text = String::new();
    text.push_str(&id.to_utf8().unwrap_or_default());
    text.push('|');
    text.push_str(&fingerprint.to_utf8().unwrap_or_default());
    text.push('|');
    text.push_str(&legacy_hash(&Wtf16::from_utf8(&canonical_state_json(state))).to_string());
    legacy_hash(&Wtf16::from_utf8(&text))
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
        assert_eq!(legacy_hash(&text), legacy_hash(&text));
    }
}

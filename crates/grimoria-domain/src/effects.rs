//! Shared effect graph, cascade order and protection predicates.

use std::collections::{BTreeSet, HashMap, HashSet};

use grimoria_wire::{Value, Wtf16};

use crate::state::{State, entries, field, text};

pub const CYCLIC_EFFECT_DEPENDENCY: &str = "CYCLIC_EFFECT_DEPENDENCY";
pub const CYCLIC_CASCADE: &str = "CYCLIC_CASCADE";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AtPhase {
    Night,
    Day,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DeadAt {
    pub phase: AtPhase,
    pub number: u32,
}

impl DeadAt {
    pub fn cycle(self) -> i64 {
        match self.phase {
            AtPhase::Night => i64::from(self.number) * 2 - 1,
            AtPhase::Day => i64::from(self.number) * 2,
        }
    }
}

/// Lossless legacy effect with typed read-only fields.
#[derive(Clone, Debug)]
pub struct EffectRecord {
    pub raw: Value,
    pub id: String,
    pub kind: String,
    pub source_id: Option<String>,
    pub target_id: Option<String>,
    pub start: Option<DeadAt>,
    pub expires: Option<DeadAt>,
    pub active: bool,
    pub permanent: bool,
    pub on_death: bool,
    pub vigormortis: bool,
    pub bmr: Option<String>,
    pub day: Option<u32>,
}

impl EffectRecord {
    pub fn from_value(value: &Value) -> Option<Self> {
        let fields = entries(value)?;
        Some(Self {
            raw: value.clone(),
            id: text(field(fields, "id"))
                .map(|value| identity_key(&value))
                .unwrap_or_else(|| "undefined".to_string()),
            kind: text(field(fields, "kind"))
                .and_then(|kind| kind.to_utf8().ok())
                .unwrap_or_default(),
            source_id: text(field(fields, "sourceId")).map(|value| identity_key(&value)),
            target_id: text(field(fields, "targetId")).map(|value| identity_key(&value)),
            start: field(fields, "start").and_then(dead_at_value),
            expires: field(fields, "expires").and_then(dead_at_value),
            active: !matches!(field(fields, "active"), Some(Value::Bool(false))),
            permanent: matches!(field(fields, "permanent"), Some(Value::Bool(true))),
            on_death: matches!(field(fields, "onDeath"), Some(Value::Bool(true))),
            vigormortis: matches!(field(fields, "vigormortis"), Some(Value::Bool(true))),
            bmr: text(field(fields, "bmr")).and_then(|value| value.to_utf8().ok()),
            day: field(fields, "day").and_then(|value| match value {
                Value::Number(number) => Some(*number as u32),
                _ => None,
            }),
        })
    }

    pub fn to_value(&self) -> Value {
        self.raw.clone()
    }

    fn impairing(&self) -> bool {
        matches!(self.kind.as_str(), "poison" | "drunk")
    }

    fn cycle(&self) -> Option<i64> {
        self.start.map(DeadAt::cycle)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EffectGraph {
    pub active_poison: Vec<String>,
    pub active_drunk: Vec<String>,
    pub impaired: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GraphResult {
    Ok(EffectGraph),
    Cyclic { effect_ids: Vec<String> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EventKind {
    Death,
    OnDeath,
    Delayed,
    ConditionalWake,
    Impairment,
    Win,
}

impl EventKind {
    fn priority(self) -> u32 {
        match self {
            Self::Death => 10,
            Self::OnDeath => 20,
            Self::Delayed => 30,
            Self::ConditionalWake => 40,
            Self::Impairment => 50,
            Self::Win => 60,
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "death" => Some(Self::Death),
            "on-death" => Some(Self::OnDeath),
            "delayed" => Some(Self::Delayed),
            "conditional-wake" => Some(Self::ConditionalWake),
            "impairment" => Some(Self::Impairment),
            "win" => Some(Self::Win),
            _ => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct CascadeItem {
    pub key: String,
    pub kind: Option<EventKind>,
    pub after: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CascadeResult {
    Ok(Vec<String>),
    Cyclic(Vec<String>),
}

pub fn order_cascade(items: &[CascadeItem]) -> CascadeResult {
    let mut by_key: HashMap<&str, &CascadeItem> = HashMap::new();
    for item in items {
        by_key.insert(item.key.as_str(), item);
    }
    let mut ids: Vec<String> = by_key.keys().map(|key| (*key).to_string()).collect();
    ids.sort();
    let mut edges: HashMap<String, BTreeSet<String>> =
        ids.iter().map(|id| (id.clone(), BTreeSet::new())).collect();
    let mut indegree: HashMap<String, usize> = ids.iter().map(|id| (id.clone(), 0)).collect();
    for item in by_key.values() {
        for after in &item.after {
            let Some(dependency) = by_key.get(after.as_str()) else {
                continue;
            };
            if dependency.key == item.key {
                continue;
            }
            if let Some(out) = edges.get_mut(&dependency.key)
                && out.insert(item.key.clone())
            {
                *indegree.get_mut(&item.key).unwrap() += 1;
            }
        }
    }
    let mut ready: Vec<String> = ids
        .iter()
        .filter(|id| indegree.get(*id).copied().unwrap_or(0) == 0)
        .cloned()
        .collect();
    let mut order = Vec::new();
    while !ready.is_empty() {
        ready.sort_by(|left, right| {
            let left_item = by_key.get(left.as_str());
            let right_item = by_key.get(right.as_str());
            let left_priority = left_item
                .and_then(|item| item.kind)
                .map_or(u32::MAX, EventKind::priority);
            let right_priority = right_item
                .and_then(|item| item.kind)
                .map_or(u32::MAX, EventKind::priority);
            left_priority
                .cmp(&right_priority)
                .then_with(|| locale_compare(left, right))
        });
        let id = ready.remove(0);
        if let Some(item) = by_key.get(id.as_str()) {
            order.push(item.key.clone());
        }
        if let Some(nexts) = edges.get(&id).cloned() {
            for next in nexts {
                let degree = indegree.get_mut(&next).unwrap();
                *degree -= 1;
                if *degree == 0 {
                    ready.push(next);
                }
            }
        }
    }
    if order.len() != ids.len() {
        let resolved: HashSet<&str> = order.iter().map(String::as_str).collect();
        return CascadeResult::Cyclic(
            ids.into_iter()
                .filter(|id| !resolved.contains(id.as_str()))
                .collect(),
        );
    }
    CascadeResult::Ok(order)
}

fn locale_key(text: &str) -> Vec<(u32, u32, u32)> {
    text.chars()
        .map(|character| {
            let lower = character.to_lowercase().next().unwrap_or(character);
            let base = match lower {
                ' ' => Some((1, 0)),
                '_' => Some((2, 0)),
                '-' => Some((3, 0)),
                '.' => Some((4, 0)),
                '0'..='9' => Some((100 + lower as u32 - '0' as u32, 0)),
                'a'..='z' => Some((200 + lower as u32 - 'a' as u32, 0)),
                'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => Some((200 + 'a' as u32 - 'a' as u32, 1)),
                'ç' => Some((200 + 'c' as u32 - 'a' as u32, 1)),
                'è' | 'é' | 'ê' | 'ë' => Some((200 + 'e' as u32 - 'a' as u32, 1)),
                'ì' | 'í' | 'î' | 'ï' => Some((200 + 'i' as u32 - 'a' as u32, 1)),
                'ñ' => Some((200 + 'n' as u32 - 'a' as u32, 1)),
                'ò' | 'ó' | 'ô' | 'õ' | 'ö' => Some((200 + 'o' as u32 - 'a' as u32, 1)),
                'ù' | 'ú' | 'û' | 'ü' => Some((200 + 'u' as u32 - 'a' as u32, 1)),
                'ý' | 'ÿ' => Some((200 + 'y' as u32 - 'a' as u32, 1)),
                'α'..='ω' => Some((400 + lower as u32 - 'α' as u32, 0)),
                _ if lower.is_ascii_lowercase() => Some((200 + lower as u32, 0)),
                _ if lower.is_ascii_digit() => Some((100 + lower as u32, 0)),
                _ if lower.is_alphanumeric() => Some((300 + lower as u32, 0)),
                _ if lower.is_control() => Some((0, lower as u32)),
                _ => Some((50, lower as u32)),
            };
            let (primary, secondary) = base.unwrap_or((500 + lower as u32, 0));
            let tertiary = if character != lower { 1 } else { 0 };
            (primary, secondary, tertiary)
        })
        .collect()
}

/// Deterministic collation matching the default TypeScript locale for ASCII
/// and the accented/Greek characters used by ruleset data. It never reads the
/// ambient locale.
pub fn locale_compare(left: &str, right: &str) -> std::cmp::Ordering {
    let left_key = locale_key(left);
    let right_key = locale_key(right);
    for (left, right) in left_key.iter().zip(right_key.iter()) {
        let order = left.cmp(right);
        if order != std::cmp::Ordering::Equal {
            return order;
        }
    }
    left_key
        .len()
        .cmp(&right_key.len())
        .then_with(|| left.cmp(right))
}

pub fn dead_at_from_value(value: &Value) -> Option<DeadAt> {
    dead_at_value(value)
}

pub fn cascade_items_from_value(value: &Value) -> Vec<CascadeItem> {
    match value {
        Value::Array(items) => items
            .iter()
            .filter_map(|item| {
                let fields = entries(item)?;
                Some(CascadeItem {
                    key: text(field(fields, "key")).map(|value| identity_key(&value))?,
                    kind: text(field(fields, "kind"))
                        .and_then(|kind| kind.to_utf8().ok())
                        .and_then(|kind| EventKind::parse(&kind)),
                    after: field(fields, "after")
                        .and_then(|after| match after {
                            Value::Array(items) => Some(items),
                            _ => None,
                        })
                        .map(|items| {
                            items
                                .iter()
                                .filter_map(|item| match item {
                                    Value::String(text) => Some(identity_key(text)),
                                    _ => None,
                                })
                                .collect()
                        })
                        .unwrap_or_default(),
                })
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn identity_key(value: &Wtf16) -> String {
    let mut key = String::new();
    for unit in value.as_code_units() {
        if (0xD800..=0xDFFF).contains(unit) {
            key.push_str(&format!("\\u{unit:04x}"));
        } else if let Some(character) = char::from_u32(u32::from(*unit)) {
            key.push(character);
        }
    }
    key
}

fn identity_value(key: &str) -> Wtf16 {
    let mut units = Vec::new();
    let mut characters = key.chars().peekable();
    while let Some(character) = characters.next() {
        if character == '\\' && characters.peek() == Some(&'u') {
            characters.next();
            let hex: String = characters.by_ref().take(4).collect();
            if let Ok(unit) = u16::from_str_radix(&hex, 16) {
                units.push(unit);
                continue;
            }
            units.extend("\\u".encode_utf16());
            units.extend(hex.encode_utf16());
            continue;
        }
        let mut buffer = [0u16; 2];
        units.extend(character.encode_utf16(&mut buffer).iter().copied());
    }
    Wtf16::from_code_units(units)
}

/// Lossless identity string for one effect field.
pub fn effect_identity(value: &Wtf16) -> String {
    identity_key(value)
}

/// Decodes a lossless identity string.
pub fn effect_identity_value(value: &str) -> Wtf16 {
    identity_value(value)
}

fn dead_at_value(value: &Value) -> Option<DeadAt> {
    let fields = entries(value)?;
    let phase = match text(field(fields, "phase"))?.to_utf8().ok()?.as_str() {
        "night" => AtPhase::Night,
        "day" => AtPhase::Day,
        _ => return None,
    };
    let number = match field(fields, "number") {
        Some(Value::Number(number)) => *number as u32,
        _ => 0,
    };
    Some(DeadAt { phase, number })
}

pub fn state_at(state: &State) -> DeadAt {
    if state
        .string("phase")
        .and_then(|phase| phase.to_utf8().ok())
        .as_deref()
        == Some("day")
    {
        let number = state
            .get("day")
            .and_then(entries)
            .and_then(|day| field(day, "number"))
            .and_then(|value| match value {
                Value::Number(number) => Some(*number as u32),
                _ => None,
            })
            .unwrap_or(0);
        DeadAt {
            phase: AtPhase::Day,
            number,
        }
    } else {
        let number = state
            .get("night")
            .and_then(entries)
            .and_then(|night| field(night, "number"))
            .and_then(|value| match value {
                Value::Number(number) => Some(*number as u32),
                _ => None,
            })
            .unwrap_or(0);
        DeadAt {
            phase: AtPhase::Night,
            number,
        }
    }
}

fn state_effects(state: &State) -> Vec<EffectRecord> {
    state
        .get("effects")
        .and_then(|effects| match effects {
            Value::Array(items) => Some(items),
            _ => None,
        })
        .map(|items| items.iter().filter_map(EffectRecord::from_value).collect())
        .unwrap_or_default()
}

struct PlayerRecord {
    id: String,
    role_id: String,
    alive: bool,
}

fn players(state: &State) -> Vec<PlayerRecord> {
    entries(state.get("players").unwrap_or(&Value::Null))
        .map(|items| {
            items
                .iter()
                .filter_map(|(id, value)| {
                    let fields = entries(value)?;
                    Some(PlayerRecord {
                        id: identity_key(id),
                        role_id: text(field(fields, "roleId"))
                            .and_then(|role| role.to_utf8().ok())
                            .unwrap_or_default(),
                        alive: !matches!(field(fields, "alive"), Some(Value::Bool(false))),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn started(effect: &EffectRecord, at: DeadAt) -> bool {
    effect.cycle().is_none_or(|cycle| cycle <= at.cycle())
}

fn expired(effect: &EffectRecord, at: DeadAt) -> bool {
    effect
        .expires
        .is_some_and(|expires| at.cycle() >= expires.cycle())
}

fn valid_source(effect: &EffectRecord, players: &[PlayerRecord]) -> bool {
    let Some(source) = effect
        .source_id
        .as_ref()
        .and_then(|id| players.iter().find(|player| &player.id == id))
    else {
        return false;
    };
    if source.role_id == "drunk" {
        return false;
    }
    if effect.permanent {
        return true;
    }
    if effect.kind == "poison" {
        return source.alive;
    }
    if effect.kind == "drunk" && !source.alive {
        return effect.on_death;
    }
    true
}

fn topological(list: &[EffectRecord]) -> CascadeResult {
    let items: Vec<CascadeItem> = list
        .iter()
        .map(|effect| CascadeItem {
            key: effect.id.clone(),
            kind: Some(EventKind::Impairment),
            after: if effect.permanent && !effect.vigormortis {
                Vec::new()
            } else {
                list.iter()
                    .filter(|other| other.id != effect.id && other.target_id == effect.source_id)
                    .map(|other| other.id.clone())
                    .collect()
            },
        })
        .collect();
    order_cascade(&items)
}

fn resolve_at(state: &State, at: DeadAt, candidates: &[EffectRecord]) -> GraphResult {
    let players = players(state);
    let mut impaired: BTreeSet<String> = players
        .iter()
        .filter(|player| player.role_id == "drunk")
        .map(|player| player.id.clone())
        .collect();
    let list: Vec<EffectRecord> = candidates
        .iter()
        .filter(|effect| {
            effect.impairing()
                && effect.active
                && started(effect, at)
                && !expired(effect, at)
                && valid_source(effect, &players)
        })
        .cloned()
        .collect();
    let order = match topological(&list) {
        CascadeResult::Ok(order) => order,
        CascadeResult::Cyclic(keys) => {
            return GraphResult::Cyclic { effect_ids: keys };
        }
    };
    let by_id: HashMap<&str, &EffectRecord> = list
        .iter()
        .map(|effect| (effect.id.as_str(), effect))
        .collect();
    let mut active_poison = BTreeSet::new();
    let mut active_drunk = BTreeSet::new();
    for id in order {
        let Some(effect) = by_id.get(id.as_str()) else {
            continue;
        };
        let source_id = effect.source_id.clone().unwrap_or_default();
        let on_death_drunk = effect.kind == "drunk" && effect.on_death;
        if impaired.contains(&source_id) && !on_death_drunk && !effect.permanent {
            continue;
        }
        if effect.kind == "poison" {
            active_poison.insert(effect.id.clone());
        } else {
            active_drunk.insert(effect.id.clone());
        }
        if let Some(target) = &effect.target_id {
            impaired.insert(target.clone());
        }
    }
    GraphResult::Ok(EffectGraph {
        active_poison: active_poison.into_iter().collect(),
        active_drunk: active_drunk.into_iter().collect(),
        impaired: impaired.into_iter().collect(),
    })
}

fn creation_invalid(
    state: &State,
    effects: &[EffectRecord],
) -> Result<HashSet<String>, Vec<String>> {
    let players = players(state);
    let mut invalid = HashSet::new();
    let mut ordered = effects.to_vec();
    ordered.sort_by(|left, right| {
        left.cycle()
            .cmp(&right.cycle())
            .then_with(|| locale_compare(&left.id, &right.id))
    });
    for effect in ordered {
        let Some(start) = effect.start else {
            continue;
        };
        let earlier: Vec<EffectRecord> = effects
            .iter()
            .filter(|other| {
                other.id != effect.id
                    && !invalid.contains(&other.id)
                    && other
                        .cycle()
                        .is_none_or(|cycle| cycle < effect.cycle().unwrap())
            })
            .cloned()
            .collect();
        if earlier.is_empty() {
            continue;
        }
        match resolve_at(state, start, &earlier) {
            GraphResult::Cyclic { effect_ids } => return Err(effect_ids),
            GraphResult::Ok(graph) => {
                let source = effect
                    .source_id
                    .as_ref()
                    .and_then(|id| players.iter().find(|player| &player.id == id));
                if effect.kind == "drunk"
                    && effect.on_death
                    && source.is_some_and(|source| !source.alive)
                {
                    continue;
                }
                if effect
                    .source_id
                    .as_ref()
                    .is_some_and(|source| graph.impaired.contains(source))
                    && !effect.permanent
                {
                    invalid.insert(effect.id.clone());
                }
            }
        }
    }
    Ok(invalid)
}

pub fn effect_graph(state: &State, at: DeadAt) -> GraphResult {
    let effects: Vec<EffectRecord> = state_effects(state)
        .into_iter()
        .filter(EffectRecord::impairing)
        .collect();
    let invalid = match creation_invalid(state, &effects) {
        Ok(invalid) => invalid,
        Err(ids) => return GraphResult::Cyclic { effect_ids: ids },
    };
    let current: Vec<EffectRecord> = effects
        .into_iter()
        .filter(|effect| !invalid.contains(&effect.id))
        .collect();
    let mut probes: Vec<DeadAt> = Vec::new();
    let mut seen = HashSet::new();
    let mut add_probe = |time: Option<DeadAt>| {
        if let Some(time) = time
            && seen.insert((time.phase, time.number))
        {
            probes.push(time);
        }
    };
    add_probe(Some(at));
    for effect in &current {
        add_probe(effect.start);
        add_probe(effect.expires);
    }
    for probe in probes {
        if let GraphResult::Cyclic { effect_ids } = resolve_at(state, probe, &current) {
            return GraphResult::Cyclic { effect_ids };
        }
    }
    resolve_at(state, at, &current)
}

pub fn effect_by_id(state: &State, id: &str) -> Option<EffectRecord> {
    state_effects(state)
        .into_iter()
        .find(|effect| effect.id == id)
}

pub fn is_impaired(state: &State, player_id: &str, at: DeadAt) -> bool {
    match effect_graph(state, at) {
        GraphResult::Ok(graph) => graph.impaired.iter().any(|id| id == player_id),
        GraphResult::Cyclic { .. } => false,
    }
}

pub fn effect_active(
    state: &State,
    effect: &EffectRecord,
    at: DeadAt,
    graph: &GraphResult,
) -> bool {
    if !effect.active {
        return false;
    }
    if effect.cycle().is_some_and(|cycle| at.cycle() < cycle) {
        return false;
    }
    if expired(effect, at) {
        return false;
    }
    if effect.kind == "role-change" {
        return true;
    }
    let GraphResult::Ok(resolved) = graph else {
        return false;
    };
    if effect.kind == "drunk" {
        return resolved.active_drunk.contains(&effect.id);
    }
    if effect.kind == "poison" {
        return resolved.active_poison.contains(&effect.id);
    }
    let players = players(state);
    let Some(source_id) = &effect.source_id else {
        return false;
    };
    let Some(source) = players.iter().find(|player| &player.id == source_id) else {
        return false;
    };
    if !source.alive {
        return false;
    }
    !resolved.impaired.contains(source_id)
}

pub fn active_effects(state: &State, kind: Option<&str>, at: DeadAt) -> Vec<EffectRecord> {
    let graph = effect_graph(state, at);
    state_effects(state)
        .into_iter()
        .filter(|effect| kind.is_none_or(|kind| effect.kind == kind))
        .filter(|effect| effect_active(state, effect, at, &graph))
        .collect()
}

pub fn protection_for(state: &State, target_id: &str, at: DeadAt) -> Option<EffectRecord> {
    active_effects(state, Some("protected"), at)
        .into_iter()
        .find(|effect| effect.target_id.as_deref() == Some(target_id))
}

fn player_role(state: &State, player_id: &str) -> Option<PlayerRecord> {
    players(state)
        .into_iter()
        .find(|player| player.id == player_id)
}

pub fn soldier_safe(state: &State, player_id: &str, at: DeadAt) -> bool {
    player_role(state, player_id)
        .is_some_and(|player| player.role_id == "soldier" && !is_impaired(state, player_id, at))
}

pub fn mayor_redirects(state: &State, player_id: &str, at: DeadAt) -> bool {
    player_role(state, player_id)
        .is_some_and(|player| player.role_id == "mayor" && !is_impaired(state, player_id, at))
}

pub fn butler_master(state: &State, player_id: &str, at: DeadAt) -> Option<String> {
    let player = player_role(state, player_id)?;
    if player.role_id != "butler" || is_impaired(state, player_id, at) {
        return None;
    }
    active_effects(state, Some("butler"), at)
        .into_iter()
        .find(|effect| effect.source_id.as_deref() == Some(player_id))
        .and_then(|effect| effect.target_id)
}

pub fn effect_graph_value(result: &GraphResult) -> Value {
    match result {
        GraphResult::Ok(graph) => Value::Object(vec![
            (Wtf16::from_utf8("ok"), Value::Bool(true)),
            (
                Wtf16::from_utf8("activePoison"),
                strings_value(&graph.active_poison),
            ),
            (
                Wtf16::from_utf8("activeDrunk"),
                strings_value(&graph.active_drunk),
            ),
            (Wtf16::from_utf8("impaired"), strings_value(&graph.impaired)),
        ]),
        GraphResult::Cyclic { effect_ids } => Value::Object(vec![
            (Wtf16::from_utf8("ok"), Value::Bool(false)),
            (
                Wtf16::from_utf8("errorCode"),
                Value::String(Wtf16::from_utf8(CYCLIC_EFFECT_DEPENDENCY)),
            ),
            (Wtf16::from_utf8("effectIds"), strings_value(effect_ids)),
        ]),
    }
}

pub fn cascade_value(result: &CascadeResult) -> Value {
    match result {
        CascadeResult::Ok(order) => Value::Object(vec![
            (Wtf16::from_utf8("ok"), Value::Bool(true)),
            (Wtf16::from_utf8("order"), strings_value(order)),
        ]),
        CascadeResult::Cyclic(keys) => Value::Object(vec![
            (Wtf16::from_utf8("ok"), Value::Bool(false)),
            (
                Wtf16::from_utf8("errorCode"),
                Value::String(Wtf16::from_utf8(CYCLIC_CASCADE)),
            ),
            (Wtf16::from_utf8("keys"), strings_value(keys)),
        ]),
    }
}

fn strings_value(values: &[String]) -> Value {
    Value::Array(
        values
            .iter()
            .map(|value| Value::String(identity_value(value)))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(effects: &str) -> State {
        State::parse(&format!(
            r#"{{"v":4,"phase":"night","night":{{"number":2}},"players":{{"1":{{"id":"1","roleId":"poisoner","alive":true}},"2":{{"id":"2","roleId":"imp","alive":true}},"3":{{"id":"3","roleId":"chef","alive":true}},"4":{{"id":"4","roleId":"soldier","alive":true}}}},"order":["1","2","3","4"],"effects":{effects}}}"#
        ))
        .unwrap()
    }

    fn at(phase: AtPhase, number: u32) -> DeadAt {
        DeadAt { phase, number }
    }

    #[test]
    fn effect_records_roundtrip_legacy_bytes() {
        let value = Value::parse(
            r#"{"id":"e1","kind":"poison","sourceId":"1","targetId":"3","start":{"phase":"night","number":1},"active":true,"unknown":{"10":1,"2":2},"note":"a\ud800"}"#,
        )
        .unwrap();
        let effect = EffectRecord::from_value(&value).unwrap();
        assert_eq!(effect.to_value().to_wire(), value.to_wire());
    }

    #[test]
    fn a_later_poison_suspends_an_earlier_effect() {
        let state = state(
            r#"[{"id":"e1","kind":"poison","sourceId":"1","targetId":"3","start":{"phase":"night","number":1},"active":true},{"id":"e2","kind":"poison","sourceId":"2","targetId":"1","start":{"phase":"night","number":1},"active":true}]"#,
        );
        let graph = effect_graph(&state, at(AtPhase::Night, 2));
        assert_eq!(
            graph,
            GraphResult::Ok(EffectGraph {
                active_poison: vec!["e2".to_string()],
                active_drunk: Vec::new(),
                impaired: vec!["1".to_string()],
            })
        );
    }

    #[test]
    fn future_expired_permanent_and_on_death_effects_are_distinct() {
        let state = state(
            r#"[{"id":"future","kind":"poison","sourceId":"1","targetId":"3","start":{"phase":"night","number":3},"active":true},{"id":"expired","kind":"poison","sourceId":"1","targetId":"3","start":{"phase":"night","number":1},"expires":{"phase":"night","number":2},"active":true},{"id":"permanent","kind":"poison","sourceId":"1","targetId":"4","start":{"phase":"night","number":1},"permanent":true,"active":true},{"id":"death","kind":"drunk","sourceId":"2","targetId":"3","start":{"phase":"night","number":1},"onDeath":true,"active":true}]"#,
        );
        let graph = effect_graph(&state, at(AtPhase::Night, 2));
        let GraphResult::Ok(graph) = graph else {
            panic!("expected graph");
        };
        assert!(graph.active_poison.contains(&"permanent".to_string()));
        assert!(!graph.active_poison.contains(&"future".to_string()));
        assert!(!graph.active_poison.contains(&"expired".to_string()));
        assert!(graph.active_drunk.contains(&"death".to_string()));
    }

    #[test]
    fn a_permanent_effect_ignores_source_impairment() {
        let state = state(
            r#"[{"id":"suspend","kind":"poison","sourceId":"2","targetId":"1","start":{"phase":"night","number":1},"active":true},{"id":"permanent","kind":"poison","sourceId":"1","targetId":"4","start":{"phase":"night","number":1},"permanent":true,"active":true}]"#,
        );
        let GraphResult::Ok(graph) = effect_graph(&state, at(AtPhase::Night, 2)) else {
            panic!("expected graph");
        };
        assert!(graph.active_poison.contains(&"permanent".to_string()));
        assert!(graph.active_poison.contains(&"suspend".to_string()));
    }

    #[test]
    fn missing_start_effects_are_earlier_history() {
        let state = state(
            r#"[{"id":"origin","kind":"poison","sourceId":"2","targetId":"1","expires":{"phase":"night","number":3},"active":true},{"id":"later","kind":"poison","sourceId":"1","targetId":"3","start":{"phase":"night","number":2},"active":true}]"#,
        );
        let GraphResult::Ok(graph) = effect_graph(&state, at(AtPhase::Night, 4)) else {
            panic!("expected graph");
        };
        assert!(graph.active_poison.is_empty());
        assert!(graph.impaired.is_empty());
    }

    #[test]
    fn a_cycle_returns_sorted_effect_ids() {
        let state = state(
            r#"[{"id":"a","kind":"poison","sourceId":"1","targetId":"2","start":{"phase":"night","number":1},"active":true},{"id":"b","kind":"poison","sourceId":"2","targetId":"1","start":{"phase":"night","number":1},"active":true}]"#,
        );
        assert_eq!(
            effect_graph(&state, at(AtPhase::Night, 2)),
            GraphResult::Cyclic {
                effect_ids: vec!["a".to_string(), "b".to_string()],
            }
        );
    }

    #[test]
    fn deterministic_collation_matches_the_typescript_default() {
        let mut keys = vec![
            "a", "A", "z", "Z", "_", "-", ".", " ", "10", "2", "é", "e", "😀", "Ω", "ü", "U",
        ];
        keys.sort_by(|left, right| locale_compare(left, right));
        assert_eq!(
            keys,
            vec![
                " ", "_", "-", ".", "😀", "10", "2", "a", "A", "e", "é", "U", "ü", "z", "Z", "Ω"
            ]
        );
    }

    #[test]
    fn cascade_order_and_cycle_match_the_shared_priorities() {
        let items = vec![
            CascadeItem {
                key: "win".to_string(),
                kind: Some(EventKind::Win),
                after: Vec::new(),
            },
            CascadeItem {
                key: "death".to_string(),
                kind: Some(EventKind::Death),
                after: Vec::new(),
            },
            CascadeItem {
                key: "wake".to_string(),
                kind: Some(EventKind::OnDeath),
                after: vec!["death".to_string()],
            },
            CascadeItem {
                key: "z".to_string(),
                kind: Some(EventKind::Delayed),
                after: Vec::new(),
            },
            CascadeItem {
                key: "a".to_string(),
                kind: Some(EventKind::Delayed),
                after: Vec::new(),
            },
        ];
        assert_eq!(
            order_cascade(&items),
            CascadeResult::Ok(vec![
                "death".to_string(),
                "wake".to_string(),
                "a".to_string(),
                "z".to_string(),
                "win".to_string(),
            ])
        );
        let cycle = vec![
            CascadeItem {
                key: "a".to_string(),
                kind: None,
                after: vec!["b".to_string()],
            },
            CascadeItem {
                key: "b".to_string(),
                kind: None,
                after: vec!["a".to_string()],
            },
        ];
        assert_eq!(
            order_cascade(&cycle),
            CascadeResult::Cyclic(vec!["a".to_string(), "b".to_string()])
        );
    }

    #[test]
    fn protection_is_shared_and_suspended_with_its_source() {
        let state = state(
            r#"[{"id":"guard","kind":"protected","sourceId":"1","targetId":"3","start":{"phase":"night","number":1},"active":true},{"id":"poison","kind":"poison","sourceId":"2","targetId":"1","start":{"phase":"night","number":1},"active":true}]"#,
        );
        assert!(protection_for(&state, "3", at(AtPhase::Night, 2)).is_none());
        assert!(soldier_safe(&state, "4", at(AtPhase::Night, 2)));
    }

    #[test]
    fn invariants_reject_duplicate_effects_and_missing_references() {
        let state = state(
            r#"[{"id":"same","kind":"poison","sourceId":"missing","targetId":"3","start":{"phase":"night","number":1},"active":true},{"id":"same","kind":"drunk","sourceId":"1","targetId":"missing","start":{"phase":"night","number":1},"active":true}]"#,
        );
        let errors = crate::invariants::check_invariants(&state);
        assert!(errors.iter().any(|error| error.contains("Повтор эффекта")));
        assert!(
            errors
                .iter()
                .any(|error| error.contains("Источник эффекта"))
        );
        assert!(errors.iter().any(|error| error.contains("Цель эффекта")));
    }

    #[test]
    fn post_command_rejects_a_cyclic_draft() {
        let state = state(
            r#"[{"id":"a","kind":"poison","sourceId":"1","targetId":"2","start":{"phase":"night","number":1},"active":true},{"id":"b","kind":"poison","sourceId":"2","targetId":"1","start":{"phase":"night","number":1},"active":true}]"#,
        );
        let failure = crate::lifecycle::post_command(&state).unwrap_err();
        assert_eq!(failure.error_code, CYCLIC_EFFECT_DEPENDENCY);
        assert_eq!(failure.reason, crate::lifecycle::CYCLE_REASON);
        assert_eq!(failure.errors, vec!["a".to_string(), "b".to_string()]);
    }
}

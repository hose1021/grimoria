//! Structural state invariants mirroring the TypeScript oracle.

use std::collections::HashSet;

use grimoria_wire::Value;

use crate::state::{State, entries, field, text};

const SUPPORTED_ROLE_IDS: [&str; 72] = [
    "washerwoman",
    "librarian",
    "investigator",
    "chef",
    "empath",
    "fortuneteller",
    "undertaker",
    "monk",
    "ravenkeeper",
    "virgin",
    "slayer",
    "soldier",
    "mayor",
    "butler",
    "drunk",
    "recluse",
    "saint",
    "poisoner",
    "spy",
    "scarletwoman",
    "baron",
    "imp",
    "chambermaid",
    "courtier",
    "exorcist",
    "fool",
    "gambler",
    "gossip",
    "grandmother",
    "innkeeper",
    "minstrel",
    "pacifist",
    "professor",
    "sailor",
    "tealady",
    "goon",
    "lunatic",
    "moonchild",
    "tinker",
    "assassin",
    "devilsadvocate",
    "godfather",
    "mastermind",
    "po",
    "pukka",
    "shabaloth",
    "zombuul",
    "artist",
    "clockmaker",
    "dreamer",
    "flowergirl",
    "juggler",
    "mathematician",
    "oracle",
    "philosopher",
    "sage",
    "savant",
    "seamstress",
    "snakecharmer",
    "towncrier",
    "barber",
    "klutz",
    "mutant",
    "sweetheart",
    "cerenovus",
    "eviltwin",
    "pithag",
    "witch",
    "fanggu",
    "nodashii",
    "vigormortis",
    "vortox",
];

fn string_set(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|item| match item {
                Value::String(text) => text.to_utf8().ok(),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn array(value: Option<&Value>) -> &[Value] {
    match value {
        Some(Value::Array(items)) => items,
        _ => &[],
    }
}

fn text_field(value: Option<&Value>) -> Option<String> {
    text(value).and_then(|value| value.to_utf8().ok())
}

pub fn check_invariants(state: &State) -> Vec<String> {
    let mut errors = Vec::new();
    let players = state.get("players").and_then(entries).unwrap_or(&[]);
    let player_ids: HashSet<String> = players
        .iter()
        .filter_map(|(id, _)| id.to_utf8().ok())
        .collect();
    let order = string_set(state.get("order"));
    let script_roles = state
        .get("script")
        .and_then(entries)
        .and_then(|script| field(script, "roles"))
        .map(|roles| string_set(Some(roles)))
        .unwrap_or_default();

    if !matches!(
        state
            .string("phase")
            .and_then(|phase| phase.to_utf8().ok())
            .as_deref(),
        Some("setup" | "deal" | "seat" | "night" | "day" | "over")
    ) {
        errors.push(format!(
            "Неизвестная фаза: {}",
            state
                .string("phase")
                .and_then(|phase| phase.to_utf8().ok())
                .unwrap_or_default()
        ));
    }
    if order.iter().collect::<HashSet<_>>().len() != order.len() {
        errors.push("Порядок мест содержит повторы.".to_string());
    }
    for id in &order {
        if !player_ids.contains(id) {
            errors.push(format!("Место без игрока: {id}"));
        }
    }
    if player_ids.len() != order.len() {
        errors.push("Игроки не совпадают с порядком мест.".to_string());
    }
    for (key, player) in players {
        let id = key.to_utf8().unwrap_or_default();
        let Some(fields) = entries(player) else {
            errors.push(format!("Некорректный игрок: {id}"));
            continue;
        };
        if text_field(field(fields, "id")).as_deref() != Some(id.as_str()) {
            errors.push(format!("Некорректный игрок: {id}"));
        }
        if let Some(role) = text_field(field(fields, "roleId"))
            && !script_roles.contains(&role)
        {
            errors.push(format!("Роль вне сценария: {id}"));
        }
        if let Some(shown) = text_field(field(fields, "shownRoleId"))
            && !SUPPORTED_ROLE_IDS.contains(&shown.as_str())
        {
            errors.push(format!("Показанная роль неизвестна: {id}"));
        }
        if let Some(master) = text_field(field(fields, "butlerMasterId"))
            && !player_ids.contains(&master)
        {
            errors.push(format!("Мастер Дворецкого не найден: {id}"));
        }
    }

    let mut effect_ids = HashSet::new();
    for effect in array(state.get("effects")) {
        let fields = entries(effect).unwrap_or(&[]);
        let Some(id) = text_field(field(fields, "id")) else {
            errors.push("Эффект без id.".to_string());
            continue;
        };
        if !effect_ids.insert(id.clone()) {
            errors.push(format!("Повтор эффекта: {id}"));
        }
        if let Some(source) = text_field(field(fields, "sourceId"))
            && !player_ids.contains(&source)
        {
            errors.push(format!("Источник эффекта не найден: {id}"));
        }
        if let Some(target) = text_field(field(fields, "targetId"))
            && !player_ids.contains(&target)
        {
            errors.push(format!("Цель эффекта не найдена: {id}"));
        }
    }
    for death in array(state.get("deaths")) {
        if !text_field(field(entries(death).unwrap_or(&[]), "playerId"))
            .is_some_and(|id| player_ids.contains(&id))
        {
            errors.push("Смерть без игрока.".to_string());
        }
    }
    for execution in array(state.get("executions")) {
        if !text_field(field(entries(execution).unwrap_or(&[]), "playerId"))
            .is_some_and(|id| player_ids.contains(&id))
        {
            errors.push("Казнь без игрока.".to_string());
        }
    }
    if let Some(day) = state.get("day").and_then(entries) {
        for nomination in array(field(day, "nominations")) {
            let fields = entries(nomination).unwrap_or(&[]);
            let nominator = text_field(field(fields, "nominatorId"));
            let nominee = text_field(field(fields, "nomineeId"));
            if !nominator.is_some_and(|id| player_ids.contains(&id))
                || !nominee.is_some_and(|id| player_ids.contains(&id))
            {
                errors.push("Номинация ссылается на отсутствующего игрока.".to_string());
            }
        }
        for death in array(field(day, "morning")) {
            if !text_field(field(entries(death).unwrap_or(&[]), "playerId"))
                .is_some_and(|id| player_ids.contains(&id))
            {
                errors.push("Утренняя смерть без игрока.".to_string());
            }
        }
        if let Some(execution) = field(day, "execution").and_then(entries)
            && !text_field(field(execution, "playerId")).is_some_and(|id| player_ids.contains(&id))
        {
            errors.push("Казнь без игрока.".to_string());
        }
    }
    if let Some(setup) = state.get("setup").and_then(entries) {
        let missing = [
            "grandmotherId",
            "evilTwinGoodPlayerId",
            "evilTwinPlayerId",
            "herringId",
        ]
        .iter()
        .any(|name| {
            text_field(field(setup, name)).is_some_and(|reference| !player_ids.contains(&reference))
        });
        if missing {
            errors.push("Ссылка настройки не найдена.".to_string());
        }
    }
    if let Some(mastermind) = state.get("mastermind").and_then(entries)
        && let Some(player_id) = text_field(field(mastermind, "playerId"))
        && !player_ids.contains(&player_id)
    {
        errors.push("Кукловод не найден.".to_string());
    }

    let mut keys = HashSet::new();
    for step in array(
        state
            .get("night")
            .and_then(entries)
            .and_then(|night| field(night, "queue")),
    ) {
        let fields = entries(step).unwrap_or(&[]);
        let Some(key) = text_field(field(fields, "key")) else {
            errors.push("Ночной шаг без ключа.".to_string());
            continue;
        };
        if !keys.insert(key.clone()) {
            errors.push(format!("Повтор ночного шага: {key}"));
        }
        if let Some(actor) = text_field(field(fields, "actorId"))
            && !player_ids.contains(&actor)
        {
            errors.push(format!("Ночной актёр не найден: {actor}"));
        }
    }

    if state
        .get("winner")
        .is_some_and(|winner| !matches!(winner, Value::Null))
        && state
            .string("phase")
            .and_then(|phase| phase.to_utf8().ok())
            .as_deref()
            != Some("over")
    {
        errors.push("Победитель объявлен вне фазы завершения.".to_string());
    }
    {
        let queue = array(
            state
                .get("night")
                .and_then(entries)
                .and_then(|night| field(night, "queue")),
        );
        let pending_heir = queue.iter().any(|step| {
            field(entries(step).unwrap_or(&[]), "pending")
                .and_then(entries)
                .and_then(|pending| text(field(pending, "kind")))
                .and_then(|kind| kind.to_utf8().ok())
                .as_deref()
                == Some("demon-inheritance")
        });
        if pending_heir
            && state
                .get("winner")
                .is_some_and(|winner| !matches!(winner, Value::Null))
        {
            errors.push("Победитель объявлен до выбора наследника Демона.".to_string());
        }
    }
    if let Some(day) = state.get("day").and_then(entries)
        && let Some(active) = text_field(field(day, "activeNominationId"))
    {
        let found = array(field(day, "nominations")).iter().any(|nomination| {
            text_field(field(entries(nomination).unwrap_or(&[]), "id")).as_deref()
                == Some(active.as_str())
        });
        if !found {
            errors.push("Активная номинация не найдена.".to_string());
        }
    }
    errors
}

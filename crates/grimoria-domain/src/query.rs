//! TS-shaped read-model queries over a full game state.
//!
//! Every entry mirrors one function exported by `src/core/engine/index.ts`.
//! The dispatcher is used by the WASM query surface (`query_state` and
//! `handle_query`); the TypeScript implementation stays the oracle.
//!
//! Argument names carried in `args`:
//!
//! | query | args |
//! | --- | --- |
//! | `activeEffects` | `kind` (optional string), `at` (optional `{phase,number}`) |
//! | `attackNeedsRedirect` | `attackerId`, `targetId`, optional `at` |
//! | `bmrDrunkEffect` | `playerId`, optional `at` |
//! | `butlerMaster` | `playerId`, optional `at` |
//! | `canSkipStep` | `stepKey` (falls back to the current step) |
//! | `characterChoices` | `targetId`, optional `actorImpaired` |
//! | `currentStep` | none |
//! | `demonChangePending` | none |
//! | `executionThreshold` | `livingCount` (falls back to the living seats) |
//! | `evilTwinHolder` | none |
//! | `infoForStep` | `stepKey`, optional `targetIds`, optional `registrations` |
//! | `isImpaired` | `playerId`, optional `at` |
//! | `madnessEffects` | optional `at` |
//! | `madnessReviewsDue` | none |
//! | `protectionFor` | `targetId`, optional `at` |
//! | `savantTruthChoices` | `playerId` |
//! | `secretsErrors` | none |
//! | `setupErrors` | none |
//! | `soldierSafe` | `playerId`, optional `at` |
//! | `stepProgress` | none |
//! | `survivesExecutionAllowed` | `playerId` |
//! | `vigormortisPoisonChoices` | `deathId` |

use grimoria_wire::{Value, Wtf16};

use crate::effects::{
    AtPhase, DeadAt, EffectRecord, GraphResult, active_effects_with_graph, effect_active,
    effect_graph, is_impaired_with_graph,
};
use crate::registry::{self, Team};
use crate::state::State;
use crate::tb::model;
use crate::tb::registration::Registrations;

/// Parses a state and one query request, returning the wire response.
pub fn query_json(state_json: &str, name: &str, args_json: &str) -> String {
    let state = match State::parse(state_json) {
        Ok(state) => state,
        Err(error) => return error.to_failure_json(),
    };
    if let Some(errors) = crate::command::query_state_errors(&state) {
        return unsupported_state_response(errors);
    }
    let args = if args_json.trim().is_empty() {
        Value::Null
    } else {
        match Value::parse(args_json) {
            Ok(args) => args,
            Err(error) => return error.to_failure_json(),
        }
    };
    match run(&state, name, &args) {
        Ok(result) => model::object(vec![("ok", Value::Bool(true)), ("result", result)]).to_wire(),
        Err(message) => grimoria_wire::WireError::ContractViolation { message }.to_failure_json(),
    }
}

fn unsupported_state_response(errors: Vec<Wtf16>) -> String {
    model::object(vec![
        ("errorCode", model::text_value("unsupported-state")),
        (
            "reason",
            model::text_value("State is outside the execution surface."),
        ),
        (
            "errors",
            Value::Array(errors.into_iter().map(Value::String).collect()),
        ),
    ])
    .to_wire()
}

/// Dispatches one read-model query by its exact camelCase name.
pub fn run(state: &State, name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "activeEffects" => Ok(active_effects(state, args)),
        "attackNeedsRedirect" => Ok(Value::Bool(attack_needs_redirect(state, args))),
        "bmrDrunkEffect" => Ok(bmr_drunk_effect(state, args)),
        "butlerMaster" => Ok(butler_master(state, args)),
        "canSkipStep" => Ok(Value::Bool(can_skip_step(state, args))),
        "characterChoices" => Ok(character_choices(state, args)),
        "currentStep" => Ok(crate::tb::night::current_step(state).unwrap_or(Value::Null)),
        "demonChangePending" => Ok(demon_change_pending(state)),
        "executionThreshold" => Ok(execution_threshold(state, args)),
        "evilTwinHolder" => Ok(evil_twin_holder(state)),
        "infoForStep" => Ok(info_for_step(state, args)),
        "isImpaired" => Ok(Value::Bool(is_impaired(state, args))),
        "madnessEffects" => Ok(madness_effects(state, args)),
        "madnessReviewsDue" => Ok(madness_reviews_due(state)),
        "protectionFor" => Ok(protection_for(state, args)),
        "savantTruthChoices" => Ok(savant_truth_choices(state, args)),
        "secretsErrors" => Ok(Value::Array(
            secrets_errors(state)
                .into_iter()
                .map(|problem| problem.to_value())
                .collect(),
        )),
        "setupErrors" => Ok(Value::Array(
            setup_errors(state)
                .into_iter()
                .map(|problem| problem.to_value())
                .collect(),
        )),
        "soldierSafe" => Ok(Value::Bool(soldier_safe(state, args))),
        "stepProgress" => Ok(step_progress(state)),
        "survivesExecutionAllowed" => Ok(Value::Bool(survives_execution_allowed(state, args))),
        "vigormortisPoisonChoices" => Ok(vigormortis_poison_choices(state, args)),
        other => Err(format!("unknown query: {other}")),
    }
}

// ---------------------------------------------------------------------------
// Argument helpers

fn arg<'a>(args: &'a Value, name: &str) -> Option<&'a Value> {
    model::get(args, name).filter(|value| !matches!(value, Value::Null))
}

fn arg_string(args: &Value, name: &str) -> Option<String> {
    arg(args, name).and_then(|value| match value {
        Value::String(text) => text.to_utf8().ok(),
        _ => None,
    })
}

fn arg_bool(args: &Value, name: &str) -> Option<bool> {
    model::boolean(args, name)
}

fn arg_number(args: &Value, name: &str) -> Option<f64> {
    model::number(args, name)
}

fn arg_ids(args: &Value, name: &str) -> Option<Vec<Wtf16>> {
    arg(args, name).map(|value| match value {
        Value::Array(items) => items
            .iter()
            .filter_map(|item| match item {
                Value::String(id) => Some(id.clone()),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    })
}

fn arg_registrations(args: &Value) -> Option<Registrations> {
    let value = arg(args, "registrations")?;
    let Value::Object(entries) = value else {
        return None;
    };
    Some(
        entries
            .iter()
            .filter_map(|(seat, value)| match value {
                Value::String(registration) => {
                    registration.to_utf8().ok().map(|text| (seat.clone(), text))
                }
                _ => None,
            })
            .collect(),
    )
}

fn parsed_at(value: &Value) -> Option<DeadAt> {
    crate::effects::dead_at_from_value(value)
}

fn at_arg(args: &Value, fallback: DeadAt) -> DeadAt {
    arg(args, "at").and_then(parsed_at).unwrap_or(fallback)
}

fn night_at(state: &State) -> DeadAt {
    DeadAt {
        phase: AtPhase::Night,
        number: model::night_number(state).max(1),
    }
}

fn day_at(state: &State) -> DeadAt {
    DeadAt {
        phase: AtPhase::Day,
        number: model::day_number(state)
            .max(model::night_number(state))
            .max(1),
    }
}

fn current_at(state: &State) -> DeadAt {
    if model::phase(state) == "day" {
        day_at(state)
    } else {
        night_at(state)
    }
}

fn player_by_id(state: &State, id: &Wtf16) -> Option<Value> {
    model::player(state, id).cloned()
}

fn player_alive(state: &State, id: &Wtf16) -> bool {
    model::player(state, id)
        .and_then(|player| model::boolean(player, "alive"))
        .unwrap_or(false)
}

fn role_team_id(role_id: &str) -> Option<String> {
    crate::registry::team_of(role_id).map(|team| team.as_str().to_string())
}

fn is_townsfolk(role_id: &str) -> bool {
    crate::registry::team_of(role_id) == Some(Team::Townsfolk)
}

fn is_minion(role_id: &str) -> bool {
    crate::registry::team_of(role_id) == Some(Team::Minion)
}

fn is_good_role(role_id: &str) -> bool {
    crate::registry::team_of(role_id).is_some_and(Team::is_good)
}

fn current_effects(state: &State) -> Vec<EffectRecord> {
    state
        .get("effects")
        .and_then(|value| match value {
            Value::Array(items) => Some(items),
            _ => None,
        })
        .map(|items| items.iter().filter_map(EffectRecord::from_value).collect())
        .unwrap_or_default()
}

fn object_or_null(value: Option<Value>) -> Value {
    value.unwrap_or(Value::Null)
}

fn string_array(values: impl IntoIterator<Item = String>) -> Value {
    Value::Array(
        values
            .into_iter()
            .map(|value| Value::String(Wtf16::from_utf8(&value)))
            .collect(),
    )
}

// ---------------------------------------------------------------------------
// Effects

fn graph_at(state: &State, at: DeadAt) -> GraphResult {
    effect_graph(state, at)
}

fn active_effects(state: &State, args: &Value) -> Value {
    let at = at_arg(args, current_at(state));
    let kind = arg_string(args, "kind").filter(|kind| !kind.is_empty());
    let graph = graph_at(state, at);
    Value::Array(
        active_effects_with_graph(state, kind.as_deref(), at, &graph)
            .into_iter()
            .map(|effect| effect.to_value())
            .collect(),
    )
}

fn is_impaired(state: &State, args: &Value) -> bool {
    let Some(id) = arg_string(args, "playerId") else {
        return false;
    };
    let id = Wtf16::from_utf8(&id);
    if player_by_id(state, &id).is_none() {
        return false;
    }
    let at = at_arg(args, current_at(state));
    is_impaired_with_graph(&graph_at(state, at), &id)
}

fn protection_for(state: &State, args: &Value) -> Value {
    let Some(id) = arg_string(args, "targetId") else {
        return Value::Null;
    };
    let id = Wtf16::from_utf8(&id);
    let at = at_arg(args, current_at(state));
    let graph = graph_at(state, at);
    object_or_null(
        crate::effects::protection_for_with_graph(state, &id, at, &graph)
            .map(|effect| effect.to_value()),
    )
}

fn soldier_safe(state: &State, args: &Value) -> bool {
    let Some(id) = arg_string(args, "playerId") else {
        return false;
    };
    let id = Wtf16::from_utf8(&id);
    let at = at_arg(args, current_at(state));
    crate::effects::soldier_safe_with_graph(state, &id, &graph_at(state, at))
}

fn bmr_drunk_effect(state: &State, args: &Value) -> Value {
    let Some(id) = arg_string(args, "playerId") else {
        return Value::Null;
    };
    let id = Wtf16::from_utf8(&id);
    let at = at_arg(args, current_at(state));
    let graph = graph_at(state, at);
    object_or_null(
        current_effects(state)
            .into_iter()
            .find(|effect| {
                effect.kind == "drunk"
                    && effect.target_id.as_ref() == Some(&id)
                    && effect_active(state, effect, at, &graph)
            })
            .map(|effect| effect.to_value()),
    )
}

fn butler_master(state: &State, args: &Value) -> Value {
    let Some(id) = arg_string(args, "playerId") else {
        return Value::Null;
    };
    let id = Wtf16::from_utf8(&id);
    let at = at_arg(args, current_at(state));
    let graph = graph_at(state, at);
    crate::effects::butler_master_with_graph(state, &id, at, &graph)
        .map_or(Value::Null, Value::String)
}

fn madness_effects(state: &State, args: &Value) -> Value {
    let at = at_arg(args, current_at(state));
    let graph = graph_at(state, at);
    Value::Array(
        active_effects_with_graph(state, Some("madness"), at, &graph)
            .into_iter()
            .map(|effect| effect.to_value())
            .collect(),
    )
}

fn madness_reviews_due(state: &State) -> Value {
    let at = day_at(state);
    let graph = graph_at(state, at);
    Value::Array(
        active_effects_with_graph(state, Some("madness"), at, &graph)
            .into_iter()
            .filter(|effect| {
                model::get(&effect.raw, "decidedDay").and_then(|value| match value {
                    Value::Number(number) => Some(*number),
                    _ => None,
                }) != Some(f64::from(at.number))
            })
            .map(|effect| effect.to_value())
            .collect(),
    )
}

// ---------------------------------------------------------------------------
// Attacks

fn attack_needs_redirect(state: &State, args: &Value) -> bool {
    let Some(target_id) = arg_string(args, "targetId") else {
        return false;
    };
    if target_id.is_empty() {
        return false;
    }
    let Some(attacker_id) = arg_string(args, "attackerId") else {
        return false;
    };
    let at = at_arg(args, current_at(state));
    let attacker = Wtf16::from_utf8(&attacker_id);
    let target = Wtf16::from_utf8(&target_id);
    let Some(attacker_player) = player_by_id(state, &attacker) else {
        return false;
    };
    let Some(target_player) = player_by_id(state, &target) else {
        return false;
    };
    let _ = attacker_player;
    let graph = graph_at(state, at);
    if is_impaired_with_graph(&graph, &attacker) {
        return false;
    }
    if !model::boolean(&target_player, "alive").unwrap_or(false) {
        return false;
    }
    if crate::effects::protection_for_with_graph(state, &target, at, &graph).is_some() {
        return false;
    }
    if crate::effects::soldier_safe_with_graph(state, &target, &graph) {
        return false;
    }
    crate::effects::mayor_redirects_with_graph(state, &target, &graph)
}

// ---------------------------------------------------------------------------
// Night queue

fn step_by_key(state: &State, key: &str) -> Option<Value> {
    crate::tb::night::night_queue(state)
        .into_iter()
        .find(|step| {
            model::string(step, "key")
                .and_then(|value| value.to_utf8().ok())
                .as_deref()
                == Some(key)
        })
}

fn query_step(state: &State, args: &Value) -> Option<Value> {
    if let Some(key) = arg_string(args, "stepKey") {
        step_by_key(state, &key)
    } else {
        crate::tb::night::current_step(state)
    }
}

const DEATH_TRIGGERED: [&str; 7] = [
    "ravenkeeper",
    "grandmother",
    "moonchild",
    "barber",
    "sweetheart",
    "sage",
    "klutz",
];

fn can_skip_step(state: &State, args: &Value) -> bool {
    let Some(step) = query_step(state, args) else {
        return false;
    };
    if model::boolean(&step, "done").unwrap_or(false)
        || model::boolean(&step, "skipped").unwrap_or(false)
    {
        return false;
    }
    if model::boolean(&step, "optional").unwrap_or(false) {
        return true;
    }
    let Some(actor_id) = model::string(&step, "actorId") else {
        return true;
    };
    let role_id = model::string(&step, "roleId")
        .and_then(|value| value.to_utf8().ok())
        .unwrap_or_default();
    if DEATH_TRIGGERED.contains(&role_id.as_str()) {
        return true;
    }
    !player_alive(state, &actor_id)
}

fn demon_change_pending(state: &State) -> Value {
    crate::tb::night::night_queue(state)
        .into_iter()
        .find(|step| {
            model::get(step, "pending")
                .is_some_and(|pending| model::string_eq(pending, "kind", "demon-inheritance"))
        })
        .unwrap_or(Value::Null)
}

fn step_progress(state: &State) -> Value {
    let queue = crate::tb::night::night_queue(state);
    let total = queue.len();
    let done = queue
        .iter()
        .filter(|step| {
            model::boolean(step, "done").unwrap_or(false)
                || model::boolean(step, "skipped").unwrap_or(false)
        })
        .count();
    model::object(vec![
        ("done", Value::Number(done as f64)),
        ("total", Value::Number(total as f64)),
    ])
}

// ---------------------------------------------------------------------------
// Day

fn execution_threshold(state: &State, args: &Value) -> Value {
    let value = arg_number(args, "livingCount")
        .filter(|value| value.is_finite())
        .unwrap_or_else(|| model::living_ids(state).len() as f64);
    let value = if value.is_nan() || value == 0.0 {
        0.0
    } else {
        value.max(0.0)
    };
    Value::Number((value / 2.0).ceil())
}

fn survives_execution_allowed(state: &State, args: &Value) -> bool {
    let Some(id) = arg_string(args, "playerId") else {
        return false;
    };
    let id = Wtf16::from_utf8(&id);
    let Some(player) = model::player(state, &id) else {
        return false;
    };
    let team = model::string(player, "team").and_then(|value| value.to_utf8().ok());
    let real_team = team.or_else(|| {
        model::role_of(player)
            .and_then(|role| role_team_id(&role))
            .map(|team| {
                if team == "minion" || team == "demon" {
                    "evil".to_string()
                } else {
                    "good".to_string()
                }
            })
    });
    if real_team.as_deref() == Some("evil") {
        return false;
    }
    let at = day_at(state);
    let graph = graph_at(state, at);
    model::living_ids(state).into_iter().any(|candidate| {
        model::player_role(state, &candidate).as_deref() == Some("pacifist")
            && !is_impaired_with_graph(&graph, &candidate)
    })
}

fn savant_truth_choices(state: &State, args: &Value) -> Value {
    let player = arg_string(args, "playerId")
        .map(|id| Wtf16::from_utf8(&id))
        .and_then(|id| player_by_id(state, &id));
    let effective_role = player.as_ref().and_then(model::effective_role);
    let townsfolk = effective_role.as_deref().is_some_and(is_townsfolk);
    if townsfolk && vortox_falsifies(state) {
        return string_array(["neither".to_string()]);
    }
    let impaired = player
        .as_ref()
        .and_then(|player| model::string(player, "id"))
        .is_some_and(|id| {
            let at = day_at(state);
            is_impaired_with_graph(&graph_at(state, at), &id)
        });
    if impaired {
        string_array([
            "first".to_string(),
            "second".to_string(),
            "both".to_string(),
            "neither".to_string(),
        ])
    } else {
        string_array(["first".to_string(), "second".to_string()])
    }
}

fn vortox_falsifies(state: &State) -> bool {
    let at = current_at(state);
    let graph = graph_at(state, at);
    model::ordered(state).into_iter().any(|(id, player)| {
        model::role_of(&player).as_deref() == Some("vortox")
            && model::boolean(&player, "alive").unwrap_or(false)
            && !is_impaired_with_graph(&graph, &id)
    })
}

// ---------------------------------------------------------------------------
// Characters and seats

fn character_choices(state: &State, args: &Value) -> Value {
    if arg_bool(args, "actorImpaired").unwrap_or(false) {
        return string_array(crate::tb::roles::ALL.iter().map(|id| (*id).to_string()));
    }
    let Some(target_id) = arg_string(args, "targetId") else {
        return Value::Array(Vec::new());
    };
    let target = Wtf16::from_utf8(&target_id);
    let Some(role_id) = model::player_role(state, &target) else {
        return Value::Array(Vec::new());
    };
    let at = current_at(state);
    if is_impaired_with_graph(&graph_at(state, at), &target) {
        return string_array([role_id]);
    }
    let all = || crate::tb::roles::ALL.iter().map(|id| (*id).to_string());
    let choices: Vec<String> = match role_id.as_str() {
        "recluse" => {
            let mut values = vec![role_id.clone()];
            values.extend(
                all().filter(|id| is_minion(id) || role_team_id(id).as_deref() == Some("demon")),
            );
            values
        }
        "spy" => {
            let mut values = vec![role_id.clone()];
            values.extend(all().filter(|id| {
                let team = role_team_id(id);
                team.as_deref() == Some("townsfolk") || team.as_deref() == Some("outsider")
            }));
            values
        }
        _ => vec![role_id],
    };
    string_array(choices)
}

fn evil_twin_holder(state: &State) -> Value {
    let at = current_at(state);
    let graph = graph_at(state, at);
    model::ordered(state)
        .into_iter()
        .find(|(id, player)| {
            model::role_of(player).as_deref() == Some("eviltwin")
                && (model::boolean(player, "alive").unwrap_or(false)
                    || minion_retains_ability(state, id, &graph))
        })
        .map(|(_, player)| player)
        .unwrap_or(Value::Null)
}

fn minion_retains_ability(state: &State, id: &Wtf16, graph: &GraphResult) -> bool {
    let Some(player) = model::player(state, id) else {
        return false;
    };
    if model::boolean(player, "alive").unwrap_or(false) {
        return false;
    }
    if model::role_of(player)
        .as_deref()
        .and_then(role_team_id)
        .as_deref()
        != Some("minion")
    {
        return false;
    }
    if is_impaired_with_graph(graph, id) {
        return false;
    }
    let killed = model::array(state.value(), "deaths").iter().any(|death| {
        !model::boolean(death, "fake").unwrap_or(false)
            && model::string(death, "playerId").as_ref() == Some(id)
            && model::boolean(death, "demon").unwrap_or(false)
            && model::string(death, "ability")
                .and_then(|value| value.to_utf8().ok())
                .as_deref()
                == Some("vigormortis")
    });
    killed && vigormortis_active(state, graph)
}

fn vigormortis_active(state: &State, graph: &GraphResult) -> bool {
    model::ordered(state).into_iter().any(|(id, player)| {
        model::role_of(&player).as_deref() == Some("vigormortis")
            && model::boolean(&player, "alive").unwrap_or(false)
            && !is_impaired_with_graph(graph, &id)
    })
}

fn vigormortis_poison_choices(state: &State, args: &Value) -> Value {
    let Some(death_id) = arg_string(args, "deathId") else {
        return Value::Array(Vec::new());
    };
    let death = Wtf16::from_utf8(&death_id);
    let Some(role_id) = model::player_role(state, &death) else {
        return Value::Array(Vec::new());
    };
    if !is_minion(&role_id) {
        return Value::Array(Vec::new());
    }
    let order = model::order(state);
    let Some(seat) = order.iter().position(|id| id == &death) else {
        return Value::Array(Vec::new());
    };
    let len = order.len() as isize;
    let mut found: Vec<Wtf16> = Vec::new();
    for direction in [1isize, -1] {
        for step in 1..len {
            let index = (seat as isize + direction * step).rem_euclid(len) as usize;
            let candidate = &order[index];
            if candidate == &death {
                continue;
            }
            if model::player_role(state, candidate)
                .as_deref()
                .is_some_and(is_townsfolk)
            {
                if !found.contains(candidate) {
                    found.push(candidate.clone());
                }
                break;
            }
        }
    }
    Value::Array(found.into_iter().map(Value::String).collect())
}

// ---------------------------------------------------------------------------
// Information

fn info_for_step(state: &State, args: &Value) -> Value {
    let Some(step) = query_step(state, args) else {
        return model::object(vec![("kind", model::text_value("none"))]);
    };
    if model::boolean(&step, "bmr").unwrap_or(false) || model::boolean(&step, "sv").unwrap_or(false)
    {
        // The edition-specific note branches live in the TypeScript bmr/sv
        // modules. The role-owned answers below are the shared subset.
    }
    let role = model::string(&step, "roleId").and_then(|value| value.to_utf8().ok());
    if model::string(&step, "kind")
        .and_then(|value| value.to_utf8().ok())
        .as_deref()
        == Some("system")
    {
        let system = model::string(&step, "system")
            .and_then(|value| value.to_utf8().ok())
            .unwrap_or_default();
        return match system.as_str() {
            "demoninfo" => model::object(vec![
                ("kind", model::text_value("demon-info")),
                (
                    "bluffs",
                    Value::Array(model::array(&step, "bluffs").to_vec()),
                ),
                (
                    "lunaticId",
                    model::string(&step, "lunaticId").map_or(Value::Null, Value::String),
                ),
            ]),
            "minioninfo" => model::object(vec![
                ("kind", model::text_value("minion-info")),
                (
                    "demonId",
                    model::string(&step, "demonId").map_or(Value::Null, Value::String),
                ),
            ]),
            _ => model::object(vec![
                ("kind", model::text_value("note")),
                (
                    "text",
                    model::text_value(
                        &model::string(&step, "note")
                            .and_then(|value| value.to_utf8().ok())
                            .unwrap_or_default(),
                    ),
                ),
            ]),
        };
    }
    let actor = model::string(&step, "actorId");
    let target_ids = arg_ids(args, "targetIds")
        .unwrap_or_else(|| model::string_ids(model::array(&step, "targetIds")));
    let registrations = arg_registrations(args).unwrap_or_else(|| {
        model::get(&step, "registrations")
            .and_then(|value| match value {
                Value::Object(entries) => Some(
                    entries
                        .iter()
                        .filter_map(|(seat, value)| match value {
                            Value::String(registration) => {
                                registration.to_utf8().ok().map(|text| (seat.clone(), text))
                            }
                            _ => None,
                        })
                        .collect(),
                ),
                _ => None,
            })
            .unwrap_or_default()
    });
    let info = match role.as_deref() {
        Some("clockmaker") => crate::tb::clockmaker::info(state, actor.as_ref()),
        Some("mathematician") => crate::tb::mathematician::info(state, actor.as_ref()),
        Some("chambermaid") => crate::tb::chambermaid::info(state, actor.as_ref(), &target_ids),
        Some("grandmother") => {
            crate::tb::grandmother::info(state, actor.as_ref(), target_ids.first())
        }
        Some("towncrier") => crate::tb::towncrier::info(state, actor.as_ref()),
        Some("juggler") => actor
            .as_ref()
            .map(|actor| crate::tb::juggler::info(state, actor))
            .unwrap_or(crate::tb::information::Info::None),
        Some("oracle") => crate::tb::oracle::info(state, actor.as_ref(), &registrations),
        Some("sage") => crate::tb::sage::info(state, actor.as_ref()),
        Some("flowergirl") => crate::tb::flowergirl::info(state, actor.as_ref()),
        Some("seamstress") => {
            crate::tb::seamstress::info(state, actor.as_ref(), &target_ids, &registrations)
        }
        _ => crate::tb::information::info_for_step(state, &step, &target_ids, &registrations),
    };
    info.to_value()
}

// ---------------------------------------------------------------------------
// Setup problems, matching `bagErrors`, `setupErrors` and `secretsErrors`.

#[derive(Clone, Debug, PartialEq)]
struct Problem {
    code: String,
    message: String,
    vars: Option<Vec<(&'static str, Value)>>,
}

impl Problem {
    fn new(code: &str, message: String) -> Self {
        Self {
            code: code.to_string(),
            message,
            vars: None,
        }
    }

    fn with_vars(code: &str, message: String, vars: Vec<(&'static str, Value)>) -> Self {
        Self {
            code: code.to_string(),
            message,
            vars: Some(vars),
        }
    }

    fn to_value(&self) -> Value {
        let mut fields = vec![
            ("code", model::text_value(&self.code)),
            ("message", model::text_value(&self.message)),
        ];
        if let Some(vars) = &self.vars {
            fields.push((
                "vars",
                Value::Object(
                    vars.iter()
                        .map(|(key, value)| (Wtf16::from_utf8(key), value.clone()))
                        .collect(),
                ),
            ));
        }
        model::object(fields)
    }
}

fn role_label(id: &str) -> String {
    match id {
        "washerwoman" => "Прачка",
        "librarian" => "Библиотекарь",
        "investigator" => "Сыщик",
        "chef" => "Повар",
        "empath" => "Эмпат",
        "fortuneteller" => "Гадалка",
        "undertaker" => "Гробовщик",
        "monk" => "Монах",
        "ravenkeeper" => "Смотритель Воронов",
        "virgin" => "Девственница",
        "slayer" => "Истребитель",
        "soldier" => "Солдат",
        "mayor" => "Мэр",
        "butler" => "Дворецкий",
        "drunk" => "Пьяница",
        "recluse" => "Затворник",
        "saint" => "Святой",
        "poisoner" => "Отравитель",
        "spy" => "Шпион",
        "scarletwoman" => "Блудница",
        "baron" => "Барон",
        "imp" => "Чёрт",
        "chambermaid" => "Горничная",
        "courtier" => "Придворный",
        "exorcist" => "Экзорцист",
        "fool" => "Шут",
        "gambler" => "Азартный Игрок",
        "gossip" => "Сплетница",
        "grandmother" => "Бабушка",
        "innkeeper" => "Трактирщик",
        "minstrel" => "Менестрель",
        "pacifist" => "Пацифист",
        "professor" => "Профессор",
        "sailor" => "Моряк",
        "tealady" => "Травница",
        "goon" => "Наёмник",
        "lunatic" => "Безумец",
        "moonchild" => "Дитя Луны",
        "tinker" => "Механик",
        "assassin" => "Ассасин",
        "devilsadvocate" => "Адвокат Дьявола",
        "godfather" => "Крёстный Отец",
        "mastermind" => "Кукловод",
        "po" => "По",
        "pukka" => "Пукка",
        "shabaloth" => "Шабалот",
        "zombuul" => "Зомбул",
        "artist" => "Художник",
        "clockmaker" => "Часовщик",
        "dreamer" => "Сновидец",
        "flowergirl" => "Цветочница",
        "juggler" => "Жонглёр",
        "mathematician" => "Математик",
        "oracle" => "Оракул",
        "philosopher" => "Философ",
        "sage" => "Мудрец",
        "savant" => "Савант",
        "seamstress" => "Швея",
        "snakecharmer" => "Заклинатель Змей",
        "towncrier" => "Глашатай",
        "barber" => "Цирюльник",
        "klutz" => "Растяпа",
        "mutant" => "Уродец",
        "sweetheart" => "Душечка",
        "cerenovus" => "Цереновус",
        "eviltwin" => "Злой Близнец",
        "pithag" => "Яга",
        "witch" => "Ведьма",
        "fanggu" => "Фань Гу",
        "nodashii" => "Но Даши",
        "vigormortis" => "Вигормортис",
        "vortox" => "Вортокс",
        _ => {
            return crate::registry::character(id)
                .map(|character| character.name.to_string())
                .unwrap_or_else(|| {
                    if id.is_empty() {
                        "—".to_string()
                    } else {
                        id.to_string()
                    }
                });
        }
    }
    .to_string()
}

fn team_label(team: &str) -> &'static str {
    match team {
        "townsfolk" => "Горожане",
        "outsider" => "Изгои",
        "minion" => "Приспешники",
        "demon" => "Демоны",
        _ => "",
    }
}

fn setup_string_array(state: &State, name: &str) -> Vec<String> {
    state
        .get("setup")
        .map(|setup| {
            model::array(setup, name)
                .iter()
                .filter_map(|value| match value {
                    Value::String(value) => value.to_utf8().ok(),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default()
}

fn setup_string(state: &State, name: &str) -> Option<String> {
    state
        .get("setup")
        .and_then(|setup| model::string(setup, name))
        .and_then(|value| value.to_utf8().ok())
}

fn setup_number(state: &State, name: &str) -> Option<f64> {
    state
        .get("setup")
        .and_then(|setup| model::number(setup, name))
}

fn script_roles(state: &State) -> Vec<String> {
    state
        .get("script")
        .map(|script| {
            model::array(script, "roles")
                .iter()
                .filter_map(|value| match value {
                    Value::String(value) => value.to_utf8().ok(),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default()
}

fn script_manual(state: &State) -> bool {
    state
        .get("script")
        .and_then(|script| model::boolean(script, "manualOnly"))
        .unwrap_or(false)
}

fn setup_info(state: &State, role: &str) -> Option<Value> {
    state
        .get("setup")
        .and_then(|setup| model::get(setup, "info"))
        .and_then(|info| model::get(info, role))
        .cloned()
}

fn composition_for_ts(count: u32, roles: &[String], godfather_outside: i32) -> Option<[i32; 4]> {
    let base = crate::tb::roles::composition(count)?;
    let has = |id: &str| roles.iter().any(|role| role == id);
    let base_outsider = base[1] as i32;
    let mut outsider = base_outsider;
    if has("baron") {
        outsider += 2;
    }
    if has("godfather") {
        outsider += godfather_outside;
    }
    if has("fanggu") {
        outsider += 1;
    }
    if has("vigormortis") && outsider > 0 {
        outsider -= 1;
    }
    let shift = outsider - base_outsider;
    Some([
        base[0] as i32 - shift,
        outsider,
        base[2] as i32,
        base[3] as i32,
    ])
}

fn bag_errors(state: &State) -> Vec<Problem> {
    let count = setup_number(state, "count").unwrap_or(0.0);
    let count_whole = count.trunc();
    let roles = setup_string_array(state, "roles");
    let bluffs = setup_string_array(state, "bluffs");
    let drunk_shown = setup_string(state, "drunkShownId");
    let lunatic_shown = setup_string(state, "lunaticShownId");
    let herring = setup_string(state, "herringId");
    let godfather_outside = match setup_number(state, "godfatherOutsider") {
        Some(value) if value < 0.0 => -1,
        _ => 1,
    };
    let pool = script_roles(state);
    let mut errors = Vec::new();
    let add = |errors: &mut Vec<Problem>, code: &str, message: String| {
        errors.push(Problem::new(code, message));
    };

    if !(5.0..=15.0).contains(&count) || count != count_whole {
        errors.push(Problem::with_vars(
            "count",
            "Число игроков должно быть от 5 до 15.".to_string(),
            vec![("count", Value::Number(count))],
        ));
        return errors;
    }
    let count = count as u32;
    if roles.len() as u32 != count {
        errors.push(Problem::with_vars(
            "size",
            format!("Выбрано {} ролей, нужно {}.", roles.len(), count),
            vec![
                ("count", Value::Number(roles.len() as f64)),
                ("required", Value::Number(f64::from(count))),
            ],
        ));
    }
    let mut unique = roles.clone();
    unique.sort();
    unique.dedup();
    if unique.len() != roles.len() {
        add(
            &mut errors,
            "duplicate",
            "Одна роль выбрана дважды.".to_string(),
        );
    }
    for id in &roles {
        if !registry::is_registered(id) {
            errors.push(Problem::with_vars(
                "unknown",
                format!("Неизвестная роль: {id}."),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        } else if !pool.iter().any(|role| role == id) {
            errors.push(Problem::with_vars(
                "outside-script",
                format!("{} не входит в выбранный сценарий.", role_label(id)),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        }
    }

    let required = composition_for_ts(count, &roles, godfather_outside);
    let mut got = [0u32; 4];
    let teams = ["townsfolk", "outsider", "minion", "demon"];
    for id in &roles {
        if let Some(team) = role_team_id(id)
            && let Some(index) = teams.iter().position(|candidate| *candidate == team)
        {
            got[index] += 1;
        }
    }
    if let Some(required) = required {
        let impossible = required.iter().any(|value| *value < 0);
        let base_outsider = crate::tb::roles::composition(count)
            .map(|value| value[1] as i32)
            .unwrap_or(0);
        let mut explained = false;
        if impossible
            && required[1] < 0
            && base_outsider == 0
            && roles.iter().any(|role| role == "godfather")
            && godfather_outside == -1
        {
            errors.push(Problem::with_vars(
                "godfather-minus",
                format!(
                    "Крёстный Отец не может убрать Изгоя: в базовом составе для {count} игроков их нет."
                ),
                vec![("count", Value::Number(f64::from(count)))],
            ));
            explained = true;
        }
        if impossible && !explained {
            errors.push(Problem::with_vars(
                "composition-impossible",
                format!(
                    "Модификаторы состава невозможны: в базовом составе для {count} игроков не хватает ролей для выбранных сдвигов."
                ),
                vec![("count", Value::Number(f64::from(count)))],
            ));
        }
        if !impossible {
            for (index, team) in teams.iter().enumerate() {
                let required_count = required[index];
                if got[index] as i32 != required_count {
                    errors.push(Problem::with_vars(
                        &format!("team-{team}"),
                        format!(
                            "{}: {} из {}.",
                            team_label(team),
                            got[index],
                            required_count
                        ),
                        vec![
                            ("team", Value::String(Wtf16::from_utf8(team))),
                            ("count", Value::Number(f64::from(got[index]))),
                            ("required", Value::Number(f64::from(required_count))),
                        ],
                    ));
                }
            }
        }
    }
    if got[3] != 1 {
        add(
            &mut errors,
            "demon",
            "В игре должен быть ровно один Демон.".to_string(),
        );
    }

    let drunk = roles.iter().any(|role| role == "drunk");
    if !drunk && drunk_shown.is_some() {
        errors.push(Problem::with_vars(
            "drunk-unused",
            "Показанная роль Пьяницы задана, но Пьяницы нет в игре.".to_string(),
            vec![(
                "shown",
                Value::String(Wtf16::from_utf8(&drunk_shown.clone().unwrap_or_default())),
            )],
        ));
    }
    if drunk {
        match &drunk_shown {
            None => add(
                &mut errors,
                "drunk-shown",
                "Выберите Горожанина, которого увидит Пьяница.".to_string(),
            ),
            Some(shown) if role_team_id(shown).as_deref() != Some("townsfolk") => {
                errors.push(Problem::with_vars(
                    "drunk-team",
                    "Пьянице можно показать только Горожанина.".to_string(),
                    vec![("shown", Value::String(Wtf16::from_utf8(shown)))],
                ));
            }
            Some(shown) if !pool.iter().any(|role| role == shown) => {
                errors.push(Problem::with_vars(
                    "drunk-outside-script",
                    "Показанная Пьянице роль не входит в выбранный сценарий.".to_string(),
                    vec![("shown", Value::String(Wtf16::from_utf8(shown)))],
                ));
            }
            Some(shown) if roles.iter().any(|role| role == shown) => {
                errors.push(Problem::with_vars(
                    "drunk-inplay",
                    "Показанная Пьянице роль не должна быть в игре.".to_string(),
                    vec![("shown", Value::String(Wtf16::from_utf8(shown)))],
                ));
            }
            Some(_) => {}
        }
    }

    if roles.iter().any(|role| role == "lunatic") {
        match &lunatic_shown {
            None => add(
                &mut errors,
                "lunatic-shown",
                "Выберите Демона, которого увидит Безумец.".to_string(),
            ),
            Some(shown) if role_team_id(shown).as_deref() != Some("demon") => {
                errors.push(Problem::with_vars(
                    "lunatic-team",
                    "Безумцу можно показать только Демона.".to_string(),
                    vec![("shown", Value::String(Wtf16::from_utf8(shown)))],
                ));
            }
            Some(shown) if !pool.iter().any(|role| role == shown) => {
                errors.push(Problem::with_vars(
                    "lunatic-outside-script",
                    "Показанный Безумцу Демон не входит в выбранный сценарий.".to_string(),
                    vec![("shown", Value::String(Wtf16::from_utf8(shown)))],
                ));
            }
            Some(_) => {}
        }
    } else if let Some(shown) = &lunatic_shown {
        errors.push(Problem::with_vars(
            "lunatic-unused",
            "Показанный Демон Безумца задан, но Безумца нет в игре.".to_string(),
            vec![("shown", Value::String(Wtf16::from_utf8(shown)))],
        ));
    }

    let needed = if count >= 7 { 3 } else { 0 };
    if bluffs.len() != needed {
        errors.push(Problem::with_vars(
            "bluffs-count",
            if needed == 0 {
                "Для 5–6 игроков блефы Демона не выдаются.".to_string()
            } else {
                format!("Нужно ровно {needed} блефа, выбрано {}.", bluffs.len())
            },
            vec![
                ("needed", Value::Number(needed as f64)),
                ("count", Value::Number(bluffs.len() as f64)),
            ],
        ));
    }
    let mut unique_bluffs = bluffs.clone();
    unique_bluffs.sort();
    unique_bluffs.dedup();
    if unique_bluffs.len() != bluffs.len() {
        add(
            &mut errors,
            "bluffs-duplicate",
            "Блефы не должны повторяться.".to_string(),
        );
    }
    for id in &bluffs {
        if !is_good_role(id) {
            errors.push(Problem::with_vars(
                "bluffs-team",
                format!("{} — не добрая роль.", role_label(id)),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        } else if !pool.iter().any(|role| role == id) {
            errors.push(Problem::with_vars(
                "bluffs-outside-script",
                format!("{} не входит в выбранный сценарий.", role_label(id)),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        }
        if roles.iter().any(|role| role == id) {
            errors.push(Problem::with_vars(
                "bluffs-inplay",
                format!("{} уже в игре.", role_label(id)),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        }
        if drunk && drunk_shown.as_deref() == Some(id.as_str()) {
            errors.push(Problem::with_vars(
                "bluffs-drunk",
                format!(
                    "{} — маска Пьяницы. Если отдать её Демону как блеф, Демон получит подсказку о Пьянице.",
                    role_label(id)
                ),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        }
        if lunatic_shown.as_deref() == Some(id.as_str()) {
            errors.push(Problem::with_vars(
                "bluffs-lunatic",
                format!(
                    "{} — маска Безумца. Если отдать её Демону как блеф, Демон получит подсказку о Безумце.",
                    role_label(id)
                ),
                vec![("role", Value::String(Wtf16::from_utf8(id)))],
            ));
        }
    }
    if let Some(herring) = &herring
        && roles.iter().any(|role| role == herring)
        && !is_good_role(herring)
    {
        errors.push(Problem::with_vars(
            "herring-team",
            "Ложная цель Гадалки должна быть доброй ролью.".to_string(),
            vec![("role", Value::String(Wtf16::from_utf8(herring)))],
        ));
    }
    errors
}

fn is_mixed_edition(roles: &[String]) -> bool {
    let mut editions = Vec::new();
    for role in roles {
        let Some(character) = registry::character(role) else {
            continue;
        };
        let edition = match character.edition {
            registry::Edition::Tb => "tb",
            registry::Edition::Bmr => "bmr",
            registry::Edition::Snv => "snv",
            _ => continue,
        };
        if !editions.contains(&edition) {
            editions.push(edition);
        }
    }
    editions.len() > 1
}

fn script_runs_automatically(state: &State) -> bool {
    let Some(script) = state.get("script") else {
        return false;
    };
    match crate::script::parse_script(script) {
        Ok(script) => crate::script::compatibility(&script).automatic,
        Err(_) => false,
    }
}

fn setup_errors(state: &State) -> Vec<Problem> {
    let mut errors = bag_errors(state);
    let roles = script_roles(state);
    if is_mixed_edition(&roles) && !script_manual(state) && !script_runs_automatically(state) {
        errors.push(Problem::new(
            "script-unsupported",
            "Этот смешанный сценарий не сертифицирован для автоматической игры: включите ручной режим ведущего.".to_string(),
        ));
    }
    let setup_roles = setup_string_array(state, "roles");
    if setup_roles.iter().any(|role| role == "eviltwin") {
        let twin = setup_string(state, "evilTwinGoodId");
        let team = twin.as_deref().and_then(role_team_id);
        let valid = twin.as_deref().is_some_and(|twin| {
            setup_roles.iter().any(|role| role == twin)
                && twin != "eviltwin"
                && matches!(team.as_deref(), Some("townsfolk") | Some("outsider"))
        });
        if !valid {
            errors.push(Problem::new(
                "evil-twin-good",
                "Выберите доброго игрока — второго Близнеца.".to_string(),
            ));
        }
    }
    errors
}

fn secrets_errors(state: &State) -> Vec<Problem> {
    let mut errors = setup_errors(state);
    if !errors.is_empty() {
        return errors;
    }
    if model::phase(state) == "setup" {
        errors.push(Problem::new(
            "not-dealt",
            "Сначала раздайте роли.".to_string(),
        ));
        return errors;
    }
    if script_manual(state) {
        return errors;
    }
    let players = model::ordered(state);
    let has = |role: &str| {
        players
            .iter()
            .any(|(_, player)| model::role_of(player).as_deref() == Some(role))
    };
    if has("fortuneteller") {
        let herring = setup_string(state, "herringId");
        match herring.and_then(|id| {
            let id = Wtf16::from_utf8(&id);
            model::player(state, &id).cloned()
        }) {
            None => errors.push(Problem::new(
                "herring",
                "Выберите красную селёдку Гадалки.".to_string(),
            )),
            Some(player) => {
                let team = model::string(&player, "team").and_then(|value| value.to_utf8().ok());
                let real = team.or_else(|| {
                    model::role_of(&player)
                        .and_then(|role| role_team_id(&role))
                        .map(|team| {
                            if team == "minion" || team == "demon" {
                                "evil".to_string()
                            } else {
                                "good".to_string()
                            }
                        })
                });
                if real.as_deref() != Some("good") {
                    errors.push(Problem::new(
                        "herring-team",
                        "Красная селёдка должна быть добрым игроком.".to_string(),
                    ));
                }
            }
        }
    }
    let info_checks = [
        ("washerwoman", "townsfolk", "Прачка"),
        ("librarian", "outsider", "Библиотекарь"),
        ("investigator", "minion", "Сыщик"),
    ];
    for (role_id, team, label) in info_checks {
        if !has(role_id) {
            continue;
        }
        let info = setup_info(state, role_id);
        if role_id == "librarian"
            && info
                .as_ref()
                .is_some_and(|info| matches!(model::get(info, "zero"), Some(Value::Bool(true))))
        {
            let fixed_outsider = players.iter().any(|(_, player)| {
                let role = model::role_of(player).unwrap_or_default();
                role_team_id(&role).as_deref() == Some("outsider") && role != "recluse"
            });
            if fixed_outsider {
                errors.push(Problem::new(
                    "librarian-zero",
                    "Библиотекарь не может узнать «ноль», если в игре есть Изгой, кроме Отшельника.".to_string(),
                ));
            }
            continue;
        }
        let Some(info) = info else {
            errors.push(Problem::new(
                &format!("info-{role_id}"),
                format!("{label}: выберите роль и двух игроков."),
            ));
            continue;
        };
        let pair_role = model::string(&info, "roleId").and_then(|value| value.to_utf8().ok());
        let pair = model::array(&info, "pair");
        if pair_role.is_none() || pair.len() != 2 {
            errors.push(Problem::new(
                &format!("info-{role_id}"),
                format!("{label}: выберите роль и двух игроков."),
            ));
            continue;
        }
        let first = pair.first().and_then(|value| match value {
            Value::String(value) => Some(value.clone()),
            _ => None,
        });
        let second = pair.get(1).and_then(|value| match value {
            Value::String(value) => Some(value.clone()),
            _ => None,
        });
        if first == second {
            errors.push(Problem::new(
                &format!("info-pair-{role_id}"),
                format!("{label}: нужны два разных игрока."),
            ));
        }
        let lookup = |id: &Option<Wtf16>| id.as_ref().and_then(|id| model::player(state, id));
        if lookup(&first).is_none() || lookup(&second).is_none() {
            errors.push(Problem::new(
                &format!("info-missing-{role_id}"),
                format!("{label}: один из игроков не найден."),
            ));
        }
        let pair_role = pair_role.unwrap_or_default();
        let pair_team = role_team_id(&pair_role);
        if pair_team.as_deref() != Some(team) {
            errors.push(Problem::new(
                &format!("info-team-{role_id}"),
                format!("{label}: выбранная роль не того типа."),
            ));
        }
        let info_team = pair_team.clone();
        let pair_players = [first.clone(), second.clone()].map(|id| lookup(&id));
        let registering = pair_players.iter().flatten().any(|player| {
            let role = model::role_of(player).unwrap_or_default();
            match info_team.as_deref() {
                Some("townsfolk") | Some("outsider") => role == "spy",
                Some("minion") => role == "recluse",
                _ => false,
            }
        });
        if !setup_string_array(state, "roles")
            .iter()
            .any(|role| role == &pair_role)
            && !registering
        {
            errors.push(Problem::new(
                &format!("info-inplay-{role_id}"),
                format!("{label}: выбранная роль должна быть в игре."),
            ));
        }
        let includes_true = pair_players.iter().flatten().any(|player| {
            let role = model::role_of(player).unwrap_or_default();
            role == pair_role
                || (matches!(info_team.as_deref(), Some("townsfolk") | Some("outsider"))
                    && role == "spy")
                || (info_team.as_deref() == Some("minion") && role == "recluse")
        });
        if !includes_true {
            errors.push(Problem::new(
                &format!("info-true-{role_id}"),
                format!(
                    "{label}: хотя бы один из двух должен быть этой ролью или подходящей регистрацией."
                ),
            ));
        }
    }

    let drunk = players
        .iter()
        .find(|(_, player)| model::role_of(player).as_deref() == Some("drunk"));
    let mask = drunk
        .and_then(|(_, player)| model::string(player, "shownRoleId"))
        .and_then(|value| value.to_utf8().ok());
    if let Some(mask) = mask
        && let Some((_, expected_team, _)) =
            info_checks.iter().find(|(role_id, _, _)| *role_id == mask)
    {
        let info = setup_info(state, &mask);
        let zero_info = mask == "librarian"
            && info
                .as_ref()
                .is_some_and(|info| model::get(info, "zero").is_some());
        if !zero_info {
            let pair_info = info.as_ref();
            let valid_pair = pair_info.is_some_and(|info| {
                let pair_role = model::string(info, "roleId")
                    .and_then(|value| value.to_utf8().ok())
                    .unwrap_or_default();
                let pair = model::array(info, "pair");
                model::boolean(info, "forDrunk").unwrap_or(false)
                    && !pair_role.is_empty()
                    && pair.len() == 2
                    && pair
                        .first()
                        .is_some_and(|value| matches!(value, Value::String(_)))
                    && pair
                        .get(1)
                        .is_some_and(|value| matches!(value, Value::String(_)))
                    && pair.first() != pair.get(1)
                    && pair.iter().all(|value| match value {
                        Value::String(id) => model::player(state, id).is_some(),
                        _ => false,
                    })
            });
            if !valid_pair {
                errors.push(Problem::new(
                    "drunk-info",
                    "Пьяница: выберите ложную роль и двух игроков.".to_string(),
                ));
            } else if pair_info
                .and_then(|info| model::string(info, "roleId"))
                .and_then(|value| value.to_utf8().ok())
                .as_deref()
                .and_then(role_team_id)
                .as_deref()
                != Some(expected_team)
            {
                errors.push(Problem::new(
                    "drunk-info-team",
                    "Пьяница: ложная роль должна быть того же типа, что показанная роль."
                        .to_string(),
                ));
            }
        }
    }
    errors
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(id: &str, role: &str, alive: bool, team: &str) -> String {
        format!(
            r#"{{"id":"{id}","seat":{id},"name":"P{id}","roleId":"{role}","shownRoleId":null,"team":"{team}","alive":{alive},"claimed":true,"reminders":[],"used":{{}},"voteToken":true,"butlerMasterId":null,"changedFrom":null,"deadAt":null,"notes":""}}"#
        )
    }

    fn game(players: &[(&str, &str, bool, &str)], body: &str) -> State {
        let order: Vec<String> = players.iter().map(|(id, ..)| format!("\"{id}\"")).collect();
        let players: Vec<String> = players
            .iter()
            .map(|(id, role, alive, team)| format!("\"{id}\":{}", player(id, role, *alive, team)))
            .collect();
        let text = format!(
            r#"{{"v":4,"id":"query-test","phase":"night","script":{{"id":"mixed","name":"Mixed","edition":"custom","roles":["washerwoman","librarian","investigator","chef","empath","fortuneteller","undertaker","monk","ravenkeeper","virgin","slayer","soldier","mayor","butler","drunk","recluse","saint","poisoner","spy","scarletwoman","baron","imp","pacifist","savant","vortox","eviltwin","vigormortis","poisoner","soldier"]}},"order":[{}],"players":{{{}}},"setup":{{"count":5,"roles":["chef","poisoner","soldier","mayor","imp"],"bluffs":[],"drunkShownId":null,"lunaticShownId":null,"godfatherOutsider":1,"herringId":null,"info":{{}},"ready":true}},"bluffs":[],"night":{{"number":2,"queue":[],"currentIndex":0,"demonChanged":false}},"day":{{"number":1,"open":false,"ended":false,"nominations":[],"execution":null}},"deaths":[],"effects":[],"corrections":[],"log":[],"notes":"","winner":null{}}}"#,
            order.join(","),
            players.join(","),
            body
        );
        State::parse(&text).expect("test state parses")
    }

    fn transform_players(mut state: State, changes: &[(&str, &str)]) -> State {
        for (id, role) in changes {
            model::with_player(&mut state, &Wtf16::from_utf8(id), |player| {
                model::set(player, "roleId", model::text_value(role));
            });
        }
        state
    }

    fn args(text: &str) -> Value {
        Value::parse(text).expect("test args parse")
    }

    fn base() -> State {
        game(
            &[
                ("1", "chef", true, "good"),
                ("2", "imp", true, "evil"),
                ("3", "soldier", true, "good"),
                ("4", "poisoner", true, "evil"),
                ("5", "mayor", true, "good"),
            ],
            "",
        )
    }

    fn with_body(body: &str) -> State {
        let base = base();
        let mut value = base.to_value();
        let extra = Value::parse(&format!("{{{body}}}")).expect("body parses");
        if let (Value::Object(root), Value::Object(fields)) = (&mut value, extra) {
            for (name, field) in fields {
                root.retain(|(existing, _)| existing != &name);
                root.push((name, field));
            }
        }
        State::from_value(value).expect("state stays an object")
    }

    #[test]
    fn active_effects_returns_the_full_effect_in_state_order() {
        let state = with_body(
            r#""effects":[
                {"id":"e1","kind":"protected","sourceId":"3","targetId":"5","start":{"phase":"night","number":1},"expires":{"phase":"night","number":3},"active":true},
                {"id":"e2","kind":"poison","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":null,"active":true},
                {"id":"e3","kind":"madness","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":null,"active":false}
            ]"#,
        );
        let result = run(&state, "activeEffects", &args("{}")).unwrap();
        let Value::Array(items) = result else {
            panic!("activeEffects returns an array");
        };
        assert_eq!(items.len(), 2);
        assert_eq!(
            items[0].to_wire(),
            r##"{"id":"e1","kind":"protected","sourceId":"3","targetId":"5","start":{"phase":"night","number":1},"expires":{"phase":"night","number":3},"active":true}"##
        );
        assert_eq!(
            run(&state, "activeEffects", &args(r#"{"kind":"poison"}"#))
                .unwrap()
                .to_wire(),
            r#"[{"id":"e2","kind":"poison","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":null,"active":true}]"#
        );
    }

    #[test]
    fn attack_needs_redirect_only_for_a_living_unimpaired_mayor() {
        let state = base();
        assert_eq!(
            run(
                &state,
                "attackNeedsRedirect",
                &args(r#"{"attackerId":"2","targetId":"5"}"#)
            )
            .unwrap(),
            Value::Bool(true)
        );
        assert_eq!(
            run(
                &state,
                "attackNeedsRedirect",
                &args(r#"{"attackerId":"2","targetId":"3"}"#)
            )
            .unwrap(),
            Value::Bool(false)
        );
        assert_eq!(
            run(
                &state,
                "attackNeedsRedirect",
                &args(r#"{"attackerId":"2","targetId":"99"}"#)
            )
            .unwrap(),
            Value::Bool(false)
        );
    }

    #[test]
    fn bmr_drunk_effect_finds_an_active_drunk_on_the_seat() {
        let state = with_body(
            r#""effects":[{"id":"d1","kind":"drunk","sourceId":"1","targetId":"3","start":{"phase":"night","number":1},"expires":null,"active":true}]"#,
        );
        let result = run(&state, "bmrDrunkEffect", &args(r#"{"playerId":"3"}"#)).unwrap();
        assert!(matches!(result, Value::Object(_)));
        assert_eq!(
            run(&state, "bmrDrunkEffect", &args(r#"{"playerId":"2"}"#)).unwrap(),
            Value::Null
        );
    }

    #[test]
    fn butler_master_returns_the_active_choice_for_a_sober_butler() {
        let mut state = with_body(
            r#""effects":[{"id":"b1","kind":"butler","sourceId":"1","targetId":"2","start":{"phase":"night","number":1},"expires":null,"active":true}]"#,
        );
        model::with_player(&mut state, &Wtf16::from_utf8("1"), |player| {
            model::set(player, "roleId", model::text_value("butler"));
        });
        assert_eq!(
            run(&state, "butlerMaster", &args(r#"{"playerId":"1"}"#))
                .unwrap()
                .to_wire(),
            r#""2""#
        );
        model::with_state_object(&mut state, |root| {
            model::set(
                root,
                "effects",
                Value::Array(vec![Value::parse(
                    r#"{"id":"p1","kind":"poison","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":null,"active":true}"#,
                )
                .unwrap()]),
            );
        });
        assert_eq!(
            run(&state, "butlerMaster", &args(r#"{"playerId":"1"}"#)).unwrap(),
            Value::Null
        );
    }

    #[test]
    fn can_skip_step_follows_optional_dead_and_mandatory_actors() {
        let state = with_body(
            r#""night":{"number":2,"queue":[
                {"key":"optional","kind":"role","roleId":"philosopher","actorId":"1","optional":true},
                {"key":"living","kind":"role","roleId":"empath","actorId":"1"},
                {"key":"dead","kind":"role","roleId":"empath","actorId":"9"},
                {"key":"trigger","kind":"role","roleId":"ravenkeeper","actorId":"1"},
                {"key":"done","kind":"role","roleId":"empath","actorId":"1","done":true}
            ],"currentIndex":0,"demonChanged":false}"#,
        );
        let skip = |key: &str| {
            run(
                &state,
                "canSkipStep",
                &args(&format!(r#"{{"stepKey":"{key}"}}"#)),
            )
            .unwrap()
            .to_wire()
        };
        assert_eq!(skip("optional"), "true");
        assert_eq!(skip("living"), "false");
        assert_eq!(skip("dead"), "true");
        assert_eq!(skip("trigger"), "true");
        assert_eq!(skip("done"), "false");
    }

    #[test]
    fn character_choices_follows_registration_and_impairment() {
        let mut state = game(
            &[
                ("1", "recluse", true, "good"),
                ("2", "spy", true, "evil"),
                ("3", "drunk", true, "good"),
                ("4", "imp", true, "evil"),
                ("5", "mayor", true, "good"),
            ],
            "",
        );
        let Value::Array(recluse) =
            run(&state, "characterChoices", &args(r#"{"targetId":"1"}"#)).unwrap()
        else {
            panic!("array");
        };
        assert!(
            recluse
                .iter()
                .any(|value| value.to_wire() == r#""recluse""#)
        );
        assert!(recluse.iter().any(|value| value.to_wire() == r#""imp""#));
        assert!(recluse.iter().all(|value| value.to_wire() != r#""mayor""#));
        let Value::Array(spy) =
            run(&state, "characterChoices", &args(r#"{"targetId":"2"}"#)).unwrap()
        else {
            panic!("array");
        };
        assert!(spy.iter().any(|value| value.to_wire() == r#""mayor""#));
        assert!(spy.iter().all(|value| value.to_wire() != r#""imp""#));
        assert_eq!(
            run(&state, "characterChoices", &args(r#"{"targetId":"99"}"#))
                .unwrap()
                .to_wire(),
            "[]"
        );
        assert_eq!(
            run(
                &state,
                "characterChoices",
                &args(r#"{"targetId":"2","actorImpaired":true}"#)
            )
            .unwrap()
            .to_wire(),
            r#"["washerwoman","librarian","investigator","chef","empath","fortuneteller","undertaker","monk","ravenkeeper","virgin","slayer","soldier","mayor","butler","drunk","recluse","saint","poisoner","spy","scarletwoman","baron","imp"]"#
        );
        model::with_state_object(&mut state, |root| {
            model::set(
                root,
                "effects",
                Value::Array(vec![Value::parse(
                    r#"{"id":"p1","kind":"poison","sourceId":"4","targetId":"2","start":{"phase":"night","number":1},"expires":null,"active":true}"#,
                )
                .unwrap()]),
            );
        });
        assert_eq!(
            run(&state, "characterChoices", &args(r#"{"targetId":"2"}"#))
                .unwrap()
                .to_wire(),
            r#"["spy"]"#
        );
    }

    #[test]
    fn current_step_and_progress_read_the_queue_in_order() {
        let state = with_body(
            r#""night":{"number":2,"queue":[
                {"key":"a","kind":"role","roleId":"chef","actorId":"1","done":true},
                {"key":"b","kind":"role","roleId":"empath","actorId":"1"},
                {"key":"c","kind":"role","roleId":"soldier","actorId":"3","skipped":true,"done":true}
            ],"currentIndex":0,"demonChanged":false}"#,
        );
        assert_eq!(
            run(&state, "currentStep", &args("{}")).unwrap().to_wire(),
            r#"{"key":"b","kind":"role","roleId":"empath","actorId":"1"}"#
        );
        assert_eq!(
            run(&state, "stepProgress", &args("{}")).unwrap().to_wire(),
            r#"{"done":2,"total":3}"#
        );
    }

    #[test]
    fn demon_change_pending_finds_the_inheritance_step() {
        let state = with_body(
            r#""night":{"number":2,"queue":[
                {"key":"a","kind":"role","roleId":"chef","actorId":"1"},
                {"key":"d","kind":"system","pending":{"kind":"demon-inheritance"}}
            ],"currentIndex":0,"demonChanged":false}"#,
        );
        assert_eq!(
            run(&state, "demonChangePending", &args("{}"))
                .unwrap()
                .to_wire(),
            r#"{"key":"d","kind":"system","pending":{"kind":"demon-inheritance"}}"#
        );
    }

    #[test]
    fn execution_threshold_rounds_half_up_and_floors_negative_input() {
        assert_eq!(
            run(&base(), "executionThreshold", &args(r#"{"livingCount":7}"#)).unwrap(),
            Value::Number(4.0)
        );
        assert_eq!(
            run(&base(), "executionThreshold", &args(r#"{"livingCount":0}"#)).unwrap(),
            Value::Number(0.0)
        );
        assert_eq!(
            run(
                &base(),
                "executionThreshold",
                &args(r#"{"livingCount":-3}"#)
            )
            .unwrap(),
            Value::Number(0.0)
        );
    }

    #[test]
    fn evil_twin_holder_ignores_a_dead_unretained_holder() {
        let state = with_body(
            r#""setup":{"count":5,"roles":["eviltwin","chef","imp","poisoner","mayor"],"bluffs":[],"drunkShownId":null,"lunaticShownId":null,"godfatherOutsider":1,"herringId":null,"info":{},"ready":true}"#,
        );
        let state = transform_players(state, &[("1", "eviltwin")]);
        let holder = run(&state, "evilTwinHolder", &args("{}")).unwrap();
        assert!(holder.to_wire().contains(r#""roleId":"eviltwin""#));
        let state = game(
            &[
                ("1", "eviltwin", false, "evil"),
                ("2", "chef", true, "good"),
                ("3", "imp", true, "evil"),
                ("4", "poisoner", true, "evil"),
                ("5", "mayor", true, "good"),
            ],
            "",
        );
        assert_eq!(
            run(&state, "evilTwinHolder", &args("{}")).unwrap(),
            Value::Null
        );
    }

    #[test]
    fn info_for_step_answers_system_and_role_steps() {
        let state = with_body(
            r#""night":{"number":2,"queue":[
                {"key":"sys","kind":"system","system":"demoninfo","bluffs":["mayor"],"lunaticId":null},
                {"key":"empath","kind":"role","roleId":"empath","actorId":"1"}
            ],"currentIndex":0,"demonChanged":false}"#,
        );
        assert_eq!(
            run(&state, "infoForStep", &args(r#"{"stepKey":"sys"}"#))
                .unwrap()
                .to_wire(),
            r#"{"kind":"demon-info","bluffs":["mayor"],"lunaticId":null}"#
        );
        assert_eq!(
            run(&state, "infoForStep", &args(r#"{"stepKey":"empath"}"#))
                .unwrap()
                .to_wire(),
            r#"{"kind":"number","value":1,"impaired":false,"needsChoice":false,"options":[]}"#
        );
    }

    #[test]
    fn is_impaired_requires_a_real_seat_and_an_active_source() {
        let state = with_body(
            r#""effects":[{"id":"p1","kind":"poison","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":null,"active":true}]"#,
        );
        assert_eq!(
            run(&state, "isImpaired", &args(r#"{"playerId":"1"}"#)).unwrap(),
            Value::Bool(true)
        );
        assert_eq!(
            run(&state, "isImpaired", &args(r#"{"playerId":"99"}"#)).unwrap(),
            Value::Bool(false)
        );
    }

    #[test]
    fn madness_queries_share_the_active_effects_and_review_day() {
        let state = with_body(
            r#""phase":"day","day":{"number":3,"open":true,"ended":false,"nominations":[],"execution":null},
               "effects":[
                {"id":"m1","kind":"madness","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":{"phase":"night","number":4},"active":true,"decidedDay":2},
                {"id":"m2","kind":"madness","sourceId":"4","targetId":"3","start":{"phase":"night","number":3},"expires":null,"active":true,"decidedDay":3}
               ]"#,
        );
        assert_eq!(
            run(&state, "madnessEffects", &args("{}"))
                .unwrap()
                .to_wire(),
            r#"[{"id":"m1","kind":"madness","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":{"phase":"night","number":4},"active":true,"decidedDay":2},{"id":"m2","kind":"madness","sourceId":"4","targetId":"3","start":{"phase":"night","number":3},"expires":null,"active":true,"decidedDay":3}]"#
        );
        assert_eq!(
            run(&state, "madnessReviewsDue", &args("{}"))
                .unwrap()
                .to_wire(),
            r#"[{"id":"m1","kind":"madness","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":{"phase":"night","number":4},"active":true,"decidedDay":2}]"#
        );
    }

    #[test]
    fn protection_for_returns_the_first_active_protection() {
        let state = with_body(
            r#""effects":[{"id":"p1","kind":"protected","sourceId":"3","targetId":"5","start":{"phase":"night","number":1},"expires":null,"active":true}]"#,
        );
        assert_eq!(
            run(&state, "protectionFor", &args(r#"{"targetId":"5"}"#))
                .unwrap()
                .to_wire(),
            r#"{"id":"p1","kind":"protected","sourceId":"3","targetId":"5","start":{"phase":"night","number":1},"expires":null,"active":true}"#
        );
        assert_eq!(
            run(&state, "protectionFor", &args(r#"{"targetId":"1"}"#)).unwrap(),
            Value::Null
        );
    }

    #[test]
    fn savant_truth_choices_follow_vortox_and_impairment() {
        let state = game(
            &[
                ("1", "savant", true, "good"),
                ("2", "vortox", false, "evil"),
                ("3", "imp", true, "evil"),
                ("4", "poisoner", true, "evil"),
                ("5", "mayor", true, "good"),
            ],
            "",
        );
        assert_eq!(
            run(&state, "savantTruthChoices", &args(r#"{"playerId":"1"}"#))
                .unwrap()
                .to_wire(),
            r#"["first","second"]"#
        );
        assert_eq!(
            run(&state, "savantTruthChoices", &args(r#"{"playerId":"99"}"#))
                .unwrap()
                .to_wire(),
            r#"["first","second"]"#
        );
        let vortox = game(
            &[
                ("1", "savant", true, "good"),
                ("2", "vortox", true, "evil"),
                ("3", "imp", true, "evil"),
                ("4", "poisoner", true, "evil"),
                ("5", "mayor", true, "good"),
            ],
            "",
        );
        assert_eq!(
            run(&vortox, "savantTruthChoices", &args(r#"{"playerId":"1"}"#))
                .unwrap()
                .to_wire(),
            r#"["neither"]"#
        );
        let impaired = with_body(
            r#""effects":[{"id":"p1","kind":"poison","sourceId":"4","targetId":"1","start":{"phase":"night","number":1},"expires":null,"active":true}]"#,
        );
        assert_eq!(
            run(
                &impaired,
                "savantTruthChoices",
                &args(r#"{"playerId":"1"}"#)
            )
            .unwrap()
            .to_wire(),
            r#"["first","second","both","neither"]"#
        );
    }

    #[test]
    fn setup_and_secrets_errors_match_the_typescript_bag() {
        let state = base();
        assert_eq!(
            run(&state, "setupErrors", &args("{}")).unwrap().to_wire(),
            "[]"
        );
        assert_eq!(
            run(&state, "secretsErrors", &args("{}")).unwrap().to_wire(),
            "[]"
        );
        let broken = with_body(
            r#""setup":{"count":5,"roles":["chef"],"bluffs":[],"drunkShownId":null,"lunaticShownId":null,"godfatherOutsider":1,"herringId":null,"info":{},"ready":true}"#,
        );
        let errors = run(&broken, "setupErrors", &args("{}")).unwrap();
        let Value::Array(items) = &errors else {
            panic!("array");
        };
        let codes: Vec<String> = items
            .iter()
            .filter_map(|item| model::string(item, "code").and_then(|value| value.to_utf8().ok()))
            .collect();
        assert_eq!(
            codes,
            vec![
                "size",
                "team-townsfolk",
                "team-minion",
                "team-demon",
                "demon"
            ]
        );
        assert!(
            items
                .iter()
                .any(|item| item.to_wire().contains("Горожане: 1 из 3."))
        );
    }

    #[test]
    fn soldier_safe_needs_a_sober_living_soldier() {
        assert_eq!(
            run(&base(), "soldierSafe", &args(r#"{"playerId":"3"}"#)).unwrap(),
            Value::Bool(true)
        );
        assert_eq!(
            run(&base(), "soldierSafe", &args(r#"{"playerId":"1"}"#)).unwrap(),
            Value::Bool(false)
        );
        assert_eq!(
            run(&base(), "soldierSafe", &args(r#"{"playerId":"99"}"#)).unwrap(),
            Value::Bool(false)
        );
    }

    #[test]
    fn survives_execution_allowed_needs_a_living_unimpaired_pacifist() {
        let state = game(
            &[
                ("1", "pacifist", true, "good"),
                ("2", "chef", true, "good"),
                ("3", "imp", true, "evil"),
                ("4", "poisoner", true, "evil"),
                ("5", "mayor", true, "good"),
            ],
            "",
        );
        assert_eq!(
            run(
                &state,
                "survivesExecutionAllowed",
                &args(r#"{"playerId":"2"}"#)
            )
            .unwrap(),
            Value::Bool(true)
        );
        assert_eq!(
            run(
                &state,
                "survivesExecutionAllowed",
                &args(r#"{"playerId":"3"}"#)
            )
            .unwrap(),
            Value::Bool(false)
        );
        assert_eq!(
            run(
                &base(),
                "survivesExecutionAllowed",
                &args(r#"{"playerId":"5"}"#)
            )
            .unwrap(),
            Value::Bool(false)
        );
    }

    #[test]
    fn vigormortis_poison_choices_are_the_nearest_townsfolk_each_side() {
        let state = game(
            &[
                ("1", "chef", true, "good"),
                ("2", "imp", true, "evil"),
                ("3", "poisoner", true, "evil"),
                ("4", "soldier", true, "good"),
                ("5", "mayor", true, "good"),
            ],
            "",
        );
        assert_eq!(
            run(
                &state,
                "vigormortisPoisonChoices",
                &args(r#"{"deathId":"3"}"#)
            )
            .unwrap()
            .to_wire(),
            r#"["4","1"]"#
        );
        assert_eq!(
            run(
                &state,
                "vigormortisPoisonChoices",
                &args(r#"{"deathId":"1"}"#)
            )
            .unwrap()
            .to_wire(),
            "[]"
        );
        assert_eq!(
            run(&state, "vigormortisPoisonChoices", &args("{}"))
                .unwrap()
                .to_wire(),
            "[]"
        );
    }

    #[test]
    fn an_unknown_query_is_a_contract_violation() {
        let error = run(&base(), "noSuchQuery", &args("{}")).unwrap_err();
        assert_eq!(error, "unknown query: noSuchQuery");
    }
}

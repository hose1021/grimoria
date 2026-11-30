//! Trouble Brewing night queue construction.
//!
//! The queue is the official nightsheet filtered to the seats in play. Step
//! completion and ability resolution are added by the character migration; the
//! queue itself is the host's ordered wake list.

use grimoria_wire::{Value, Wtf16};

use crate::kernel::ExecutionContext;
use crate::state::State;

use super::model::{self, object, set, text_value};
use super::roles::{self, Team};
use super::setup::add_setup_log;

fn make_step(
    key: String,
    kind: &str,
    role_id: Option<&str>,
    actor_id: Option<&Wtf16>,
    order: u32,
    info_kind: &str,
    target_mode: &str,
) -> Value {
    let actor = actor_id.map_or(Value::Null, |id| Value::String(id.clone()));
    object(vec![
        ("key", text_value(&key)),
        ("kind", text_value(kind)),
        ("roleId", role_id.map_or(Value::Null, text_value)),
        ("actorId", actor.clone()),
        (
            "actorName",
            actor_id.map_or(Value::Null, |id| {
                text_value(&id.to_utf8().unwrap_or_default())
            }),
        ),
        ("actorAlive", Value::Bool(actor_id.is_some())),
        ("order", Value::Number(f64::from(order))),
        ("targetMode", text_value(target_mode)),
        ("infoKind", text_value(info_kind)),
        ("targetIds", Value::Array(Vec::new())),
        ("redirectId", Value::Null),
        ("registrations", Value::Object(Vec::new())),
        ("given", Value::Null),
        ("result", Value::Null),
        ("note", Value::Null),
        ("pending", Value::Null),
        ("done", Value::Bool(false)),
        ("skipped", Value::Bool(false)),
        ("completedAt", Value::Null),
    ])
}

fn role_step_spec(role_id: &str) -> (&'static str, &'static str) {
    match role_id {
        "washerwoman" | "librarian" | "investigator" => ("one-of-two", "none"),
        "chef" | "empath" => ("number", "none"),
        "fortuneteller" => ("yes-no", "two"),
        "undertaker" | "ravenkeeper" => ("character", "one-any"),
        "monk" => ("none", "one-other"),
        "butler" => ("none", "one-other"),
        "poisoner" => ("none", "one-any"),
        "imp" => ("none", "one-any"),
        "spy" => ("grimoire", "none"),
        "scarletwoman" => ("none", "none"),
        _ => ("none", "none"),
    }
}

fn living_with_role(state: &State, role_id: &str) -> Option<Wtf16> {
    model::first_actor(state, role_id)
}

/// Builds the queue for the current night number.
pub fn build_queue(state: &State) -> Vec<Value> {
    let night = model::night_number(state).max(1);
    let first = night == 1;
    let sequence: &[&str] = if first {
        &roles::FIRST_NIGHT
    } else {
        &roles::OTHER_NIGHT
    };
    let size = model::order(state).len();
    let living = model::living_ids(state);
    let mut steps = Vec::new();
    for (index, role_id) in sequence.iter().enumerate() {
        if *role_id == "minioninfo" {
            if !first || size < 7 {
                continue;
            }
            let minions: Vec<Wtf16> = living
                .iter()
                .filter(|id| {
                    model::player_role(state, id)
                        .as_deref()
                        .and_then(roles::team_of)
                        == Some(Team::Minion)
                })
                .cloned()
                .collect();
            let demon = living.iter().find(|id| {
                model::player_role(state, id)
                    .as_deref()
                    .and_then(roles::team_of)
                    == Some(Team::Demon)
            });
            if minions.is_empty() || demon.is_none() {
                continue;
            }
            let mut step = make_step(
                format!("n{night}-{index}-system-all"),
                "system",
                None,
                None,
                index as u32,
                "minion-info",
                "none",
            );
            set(&mut step, "system", text_value("minioninfo"));
            set(
                &mut step,
                "actorIds",
                Value::Array(minions.into_iter().map(Value::String).collect()),
            );
            set(
                &mut step,
                "demonId",
                demon.map_or(Value::Null, |id| Value::String(id.clone())),
            );
            steps.push(step);
            continue;
        }
        if *role_id == "demoninfo" {
            if !first || size < 7 {
                continue;
            }
            let demon = living.iter().find(|id| {
                model::player_role(state, id)
                    .as_deref()
                    .and_then(roles::team_of)
                    == Some(Team::Demon)
            });
            let Some(demon) = demon else {
                continue;
            };
            let mut step = make_step(
                format!("n{night}-{index}-system-all"),
                "system",
                None,
                None,
                index as u32,
                "demon-info",
                "none",
            );
            set(&mut step, "system", text_value("demoninfo"));
            set(
                &mut step,
                "actorIds",
                Value::Array(vec![Value::String(demon.clone())]),
            );
            set(&mut step, "demonId", Value::String(demon.clone()));
            set(
                &mut step,
                "bluffs",
                model::get(state.value(), "bluffs")
                    .cloned()
                    .unwrap_or(Value::Array(Vec::new())),
            );
            steps.push(step);
            continue;
        }
        if *role_id == "undertaker" && model::execution_death(state, night - 1).is_none() {
            continue;
        }
        if *role_id == "ravenkeeper" {
            let died_tonight = model::ordered(state)
                .into_iter()
                .find(|(_, player)| {
                    model::effective_role(player).as_deref() == Some("ravenkeeper")
                        && !model::boolean(player, "alive").unwrap_or(false)
                        && model::get(player, "deadAt").is_some_and(|dead_at| {
                            model::string_eq(dead_at, "phase", "night")
                                && model::integer(dead_at, "number") == Some(night)
                        })
                })
                .map(|(id, _)| id);
            if let Some(actor) = died_tonight {
                let actor_text = actor.to_utf8().unwrap_or_default();
                let key = format!("n{night}-{index}-ravenkeeper-{actor_text}");
                let mut step = make_step(
                    key,
                    "role",
                    Some(role_id),
                    Some(&actor),
                    index as u32,
                    "character",
                    "one-any",
                );
                set(&mut step, "actorAlive", Value::Bool(false));
                set(&mut step, "deadTonight", Value::Bool(true));
                steps.push(step);
            }
            continue;
        }
        let Some(actor) = living_with_role(state, role_id) else {
            continue;
        };
        let (info_kind, target_mode) = role_step_spec(role_id);
        let actor_text = actor.to_utf8().unwrap_or_default();
        let key = format!("n{night}-{index}-{role_id}-{actor_text}");
        let step = make_step(
            key,
            "role",
            Some(role_id),
            Some(&actor),
            index as u32,
            info_kind,
            target_mode,
        );
        steps.push(step);
    }
    steps
}

/// Begins the current night and stores its queue.
pub fn start_night(state: &mut State, context: &mut ExecutionContext) -> Result<(), String> {
    if model::phase(state) == "night" && !night_queue(state).is_empty() {
        return Ok(());
    }
    if model::setup_roles(state).is_empty() {
        return Err("Сначала раздайте роли.".to_string());
    }
    if model::ordered(state)
        .iter()
        .any(|(_, player)| model::role_of(player).is_none())
    {
        return Err("Раздайте роли всем игрокам.".to_string());
    }
    if model::night_number(state) < 1 {
        model::set_number_field(state, "number", 1);
    }
    model::set_text(state, "phase", "night");
    let night = model::night_number(state).max(1);
    model::with_state_object(state, |root| {
        let night_value = super::model::field_mut(root, "night").expect("night exists");
        set(night_value, "number", Value::Number(f64::from(night)));
        set(night_value, "demonChanged", Value::Bool(false));
        set(night_value, "currentIndex", Value::Number(0.0));
    });
    let queue = build_queue(state);
    model::with_state_object(state, |root| {
        let night_value = super::model::field_mut(root, "night").expect("night exists");
        set(night_value, "queue", Value::Array(queue));
    });
    super::model::with_state_object(state, |root| {
        if let Some(day) = super::model::field_mut(root, "day") {
            set(day, "number", Value::Number(f64::from(night)));
        }
        if let Some(setup) = super::model::field_mut(root, "setup") {
            set(setup, "ready", Value::Bool(true));
        }
    });
    add_setup_log(
        state,
        context,
        &format!("Ночь {night}"),
        "Разбудите роли по порядку. Не называйте роли вслух.",
        None,
        false,
    );
    Ok(())
}

pub fn night_queue(state: &State) -> Vec<Value> {
    model::get(state.value(), "night")
        .map(|night| model::array(night, "queue").to_vec())
        .unwrap_or_default()
}

pub fn current_step(state: &State) -> Option<Value> {
    night_queue(state).into_iter().find(|step| {
        !model::boolean(step, "done").unwrap_or(false)
            && !model::boolean(step, "skipped").unwrap_or(false)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tb::setup::tests_support::{game, inputs, with_bluffs};
    use crate::tb::setup::{deal_game, setup_problems};

    fn dealt(count: u32, bag: &[&str]) -> State {
        let mut state = game(count, bag);
        with_bluffs(&mut state);
        let _ = setup_problems(&state);
        let mut context = ExecutionContext::new(
            Wtf16::from_utf8("cmd"),
            Wtf16::from_utf8("2026-11-30T00:00:00.000Z"),
            Wtf16::from_utf8(crate::command::RULESET_VERSION),
            &Wtf16::from_utf8("fp"),
            &state,
        );
        deal_game(&mut state, None, &mut context).unwrap();
        state
    }

    #[test]
    fn the_first_night_has_the_official_order() {
        let state = dealt(
            8,
            &[
                "washerwoman",
                "librarian",
                "investigator",
                "chef",
                "empath",
                "butler",
                "poisoner",
                "imp",
            ],
        );
        let queue = build_queue(&state);
        let roles: Vec<String> = queue
            .iter()
            .filter_map(|step| model::string(step, "roleId"))
            .filter_map(|value| value.to_utf8().ok())
            .collect();
        assert_eq!(
            roles,
            vec![
                "poisoner",
                "washerwoman",
                "librarian",
                "investigator",
                "chef",
                "empath",
                "butler"
            ]
        );
        let systems: Vec<String> = queue
            .iter()
            .filter_map(|step| model::string(step, "system"))
            .filter_map(|value| value.to_utf8().ok())
            .collect();
        assert_eq!(systems, vec!["minioninfo", "demoninfo"]);
        let _ = inputs();
    }

    #[test]
    fn a_five_player_game_has_no_minion_or_demon_info() {
        let state = dealt(5, &["washerwoman", "soldier", "virgin", "poisoner", "imp"]);
        let queue = build_queue(&state);
        assert!(queue.iter().all(|step| {
            model::string(step, "system")
                .and_then(|value| value.to_utf8().ok())
                .is_none()
        }));
    }
}

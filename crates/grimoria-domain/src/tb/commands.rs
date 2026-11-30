//! Trouble Brewing command specs over the shared kernel.

use grimoria_wire::Value;

use crate::command::{
    CommandOutcome, CommandSpec, PrepareFailure, prepared_payload_error, reject_with_code,
};
use crate::kernel::ExecutionContext;
use crate::state::{State, entries, field, text};

use super::model::{self, object};
use super::setup;

fn validate_start_game(payload: &Value) -> Result<(), PrepareFailure> {
    let fields = entries(payload).expect("payload is an object");
    for (name, value) in fields {
        match name.to_utf8().as_deref() {
            Ok("assignment") => {
                if !matches!(value, Value::Object(_)) {
                    return Err(prepared_payload_error("assignment", "startGame", "object"));
                }
            }
            Ok("secrets") => {
                if !matches!(value, Value::Bool(_)) {
                    return Err(prepared_payload_error("secrets", "startGame", "boolean"));
                }
            }
            Ok(_) => {
                return Err(prepared_payload_error(
                    &name.to_utf8().unwrap_or_default(),
                    "startGame",
                    "known fields",
                ));
            }
            Err(_) => return Err(prepared_payload_error("?", "startGame", "UTF-8 field")),
        }
    }
    Ok(())
}

fn apply_start_game(
    state: &mut State,
    payload: &Value,
    context: &mut ExecutionContext,
) -> CommandOutcome {
    let fields = entries(payload).unwrap_or(&[]);
    let assignment = field(fields, "assignment").filter(|value| matches!(value, Value::Object(_)));
    let secrets = !matches!(field(fields, "secrets"), Some(Value::Bool(false)));
    match setup::start_game(state, assignment, secrets, context) {
        Ok(()) => CommandOutcome::Allowed {
            result: object(vec![("ok", Value::Bool(true))]),
            follow_up: model::get(state.value(), "night")
                .and_then(|night| {
                    model::array(night, "queue")
                        .iter()
                        .find(|step| {
                            !model::boolean(step, "done").unwrap_or(false)
                                && !model::boolean(step, "skipped").unwrap_or(false)
                        })
                        .cloned()
                })
                .unwrap_or(Value::Null),
        },
        Err(reason) => CommandOutcome::Rejected {
            reason,
            error_code: None,
            errors: Value::Null,
        },
    }
}

fn validate_claim_seat(payload: &Value) -> Result<(), PrepareFailure> {
    let fields = entries(payload).expect("payload is an object");
    for name in ["playerId", "name"] {
        match field(fields, name) {
            Some(Value::String(_)) => {}
            _ => return Err(prepared_payload_error(name, "claimSeat", "string")),
        }
    }
    for (name, _) in fields {
        if !matches!(name.to_utf8().as_deref(), Ok("playerId") | Ok("name")) {
            return Err(prepared_payload_error(
                &name.to_utf8().unwrap_or_default(),
                "claimSeat",
                "known fields",
            ));
        }
    }
    Ok(())
}

fn apply_claim_seat(
    state: &mut State,
    payload: &Value,
    _context: &mut ExecutionContext,
) -> CommandOutcome {
    let fields = entries(payload).unwrap_or(&[]);
    let id = text(field(fields, "playerId")).unwrap_or_default();
    let name = text(field(fields, "name"))
        .and_then(|value| value.to_utf8().ok())
        .unwrap_or_default();
    if model::player(state, &id).is_none() {
        return reject_with_code("error.1", "Игрок не найден.");
    }
    match setup::claim_seat(state, &id, &name) {
        Ok(()) => CommandOutcome::Allowed {
            result: object(vec![("ok", Value::Bool(true))]),
            follow_up: Value::Null,
        },
        Err(code) => {
            let reason = match code {
                "error.48" => "Роль ещё не раздана.",
                "error.49" => "Этот номер уже занят.",
                _ => "Игрок не найден.",
            };
            reject_with_code(code, reason)
        }
    }
}

fn validate_auto_secrets(payload: &Value) -> Result<(), PrepareFailure> {
    let fields = entries(payload).expect("payload is an object");
    for (name, value) in fields {
        match name.to_utf8().as_deref() {
            Ok("onlyMissing") => {
                if !matches!(value, Value::Bool(_)) {
                    return Err(prepared_payload_error(
                        "onlyMissing",
                        "autoSecrets",
                        "boolean",
                    ));
                }
            }
            Ok(_) => {
                return Err(prepared_payload_error(
                    &name.to_utf8().unwrap_or_default(),
                    "autoSecrets",
                    "known fields",
                ));
            }
            Err(_) => return Err(prepared_payload_error("?", "autoSecrets", "UTF-8 field")),
        }
    }
    Ok(())
}

fn apply_auto_secrets(
    state: &mut State,
    payload: &Value,
    _context: &mut ExecutionContext,
) -> CommandOutcome {
    let only_missing = matches!(
        field(entries(payload).unwrap_or(&[]), "onlyMissing"),
        Some(Value::Bool(true))
    );
    setup::auto_secrets(state, only_missing);
    let errors = setup::secrets_problems(state);
    if errors.is_empty() {
        CommandOutcome::Allowed {
            result: object(vec![("ok", Value::Bool(true))]),
            follow_up: Value::Null,
        }
    } else {
        CommandOutcome::Rejected {
            reason: errors[0].message.clone(),
            error_code: None,
            errors: Value::Array(errors.iter().map(|problem| problem.to_value()).collect()),
        }
    }
}

fn no_events(
    _before: &State,
    _after: &State,
    _prepared: &crate::command::PreparedCommand,
) -> Vec<Value> {
    Vec::new()
}

pub static START_GAME: CommandSpec = CommandSpec {
    kind: crate::command::CommandKind::StartGame,
    name: "startGame",
    undoable: true,
    reset_history: false,
    validate: validate_start_game,
    apply: apply_start_game,
    events: no_events,
    lifecycle: crate::lifecycle::post_command_hook,
};

pub static CLAIM_SEAT: CommandSpec = CommandSpec {
    kind: crate::command::CommandKind::ClaimSeat,
    name: "claimSeat",
    undoable: true,
    reset_history: false,
    validate: validate_claim_seat,
    apply: apply_claim_seat,
    events: no_events,
    lifecycle: crate::lifecycle::post_command_hook,
};

pub static AUTO_SECRETS: CommandSpec = CommandSpec {
    kind: crate::command::CommandKind::AutoSecrets,
    name: "autoSecrets",
    undoable: true,
    reset_history: false,
    validate: validate_auto_secrets,
    apply: apply_auto_secrets,
    events: no_events,
    lifecycle: crate::lifecycle::post_command_hook,
};

#[cfg(test)]
mod tests {
    use super::*;
    use crate::command::{Inputs, apply};
    use crate::tb::model::{key, text_value};
    use crate::tb::setup::tests_support::{game, with_bluffs};

    fn inputs() -> Inputs {
        Inputs::parse(r#"{"timestamp":"2026-11-30T00:00:00.000Z","seed":"s","id":"cmd-1"}"#)
            .unwrap()
    }

    #[test]
    fn start_game_deals_and_builds_the_first_night() {
        let mut state = game(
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
        with_bluffs(&mut state);
        let result = apply(
            &mut state,
            &Value::parse(r#"{"id":"cmd-1","type":"startGame","payload":{}}"#).unwrap(),
            &inputs(),
        );
        assert_eq!(
            text(field(entries(&result).unwrap(), "status"))
                .and_then(|value| value.to_utf8().ok())
                .as_deref(),
            Some("allowed")
        );
        assert_eq!(model::phase(&state), "night");
        assert!(!super::super::night::night_queue(&state).is_empty());
    }

    #[test]
    fn an_unknown_command_field_is_rejected_before_mutation() {
        let mut state = game(5, &["washerwoman", "soldier", "virgin", "poisoner", "imp"]);
        let before = state.to_json();
        let result = apply(
            &mut state,
            &Value::parse(r#"{"id":"cmd-1","type":"startGame","payload":{"unexpected":true}}"#)
                .unwrap(),
            &inputs(),
        );
        assert_eq!(state.to_json(), before);
        assert_eq!(
            text(field(entries(&result).unwrap(), "errorCode"))
                .and_then(|value| value.to_utf8().ok())
                .as_deref(),
            Some("command-payload")
        );
    }

    #[test]
    fn a_second_claim_of_one_seat_is_rejected() {
        let mut state = game(5, &["washerwoman", "soldier", "virgin", "poisoner", "imp"]);
        model::with_player(&mut state, &key("1"), |player| {
            model::set(player, "roleId", text_value("soldier"));
        });
        let first = Value::parse(
            r#"{"id":"a","type":"claimSeat","payload":{"playerId":"1","name":"Аня"}}"#,
        )
        .unwrap();
        let second = Value::parse(
            r#"{"id":"b","type":"claimSeat","payload":{"playerId":"1","name":"Боря"}}"#,
        )
        .unwrap();
        apply(&mut state, &first, &inputs());
        let rejected = apply(&mut state, &second, &inputs());
        assert_eq!(
            text(field(entries(&rejected).unwrap(), "errorCode"))
                .and_then(|value| value.to_utf8().ok())
                .as_deref(),
            Some("error.49")
        );
    }
}

//! The Moonchild (Bad Moon Rising).
//!
//! Pinned source: `docs/official/wiki/Moonchild.r1783.wikitext`.
//!
//! "When you learn that you died, publicly choose 1 alive player. Tonight, if it
//! was a good player, they die."
//!
//! The death is not the wake: a Moonchild who dies is queued for the following
//! night, when the public choice is made and resolved. The choice-time
//! alignments are the ones that matter, so a Goon that turns evil later is
//! judged by the alignment it had when it was chosen. The ability resolves
//! once: a second death never re-arms it.

use grimoria_wire::{Value, Wtf16};

use crate::effects::{is_impaired, state_at};
use crate::kernel::ExecutionContext;
use crate::state::State;

use super::{death, model};

/// What one resolved choice means.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The chosen player was good and dies.
    Killed,
    /// The chosen player was evil when chosen.
    TargetEvil,
    /// The Moonchild was evil when choosing.
    MoonchildEvil,
    /// The chosen player is already dead.
    TargetDead,
    /// The Moonchild was drunk or poisoned at resolution.
    Impaired,
}

/// The dead Moonchild whose death has not been resolved yet.
pub fn pending(state: &State) -> Option<Wtf16> {
    model::ordered(state)
        .into_iter()
        .find(|(_, player)| {
            model::role_of(player).as_deref() == Some("moonchild")
                && !model::boolean(player, "alive").unwrap_or(false)
                && !resolved_state(player)
        })
        .map(|(id, _)| id)
}

/// Whether this Moonchild's death trigger was already resolved.
pub fn resolved(state: &State, actor: &Wtf16) -> bool {
    model::player(state, actor).is_some_and(resolved_state)
}

/// The public choice recorded on the Moonchild's seat, if any.
pub fn recorded_target(state: &State, actor: &Wtf16) -> Option<Wtf16> {
    used_field(state, actor, "moonchildTarget").and_then(|value| match value {
        Value::String(target) => Some(target),
        _ => None,
    })
}

/// Makes the printed choice and, if both the Moonchild and the chosen player
/// were good when the choice was made, kills the chosen player tonight.
pub fn resolve(
    state: &mut State,
    context: &mut ExecutionContext,
    actor: &Wtf16,
    target: &Wtf16,
) -> Outcome {
    let moonchild_good = is_good(state, actor);
    let target_good = is_good(state, target);
    record(state, actor, target, target_good);
    mark_resolved(state, actor);
    if is_impaired(state, actor, state_at(state)) {
        return Outcome::Impaired;
    }
    if !moonchild_good {
        return Outcome::MoonchildEvil;
    }
    if !target_good {
        return Outcome::TargetEvil;
    }
    if !model::is_alive(state, target) {
        return Outcome::TargetDead;
    }
    let number = model::night_number(state).max(1);
    death::kill(state, context, target, "ability", "night", number);
    Outcome::Killed
}

fn record(state: &mut State, actor: &Wtf16, target: &Wtf16, target_good: bool) {
    model::with_player(state, actor, |player| {
        let used = object_with_choice(target, target_good);
        if let Some(existing) = model::field_mut(player, "used") {
            model::set(existing, "moonchildTarget", Value::String(target.clone()));
            model::set(
                existing,
                "moonchildTargetEvil",
                Value::Bool(!target_good),
            );
        } else {
            model::set(player, "used", used);
        }
    });
}

fn object_with_choice(target: &Wtf16, target_good: bool) -> Value {
    model::object(vec![
        (
            "moonchildTarget",
            Value::String(target.clone()),
        ),
        ("moonchildTargetEvil", Value::Bool(!target_good)),
    ])
}

fn mark_resolved(state: &mut State, actor: &Wtf16) {
    model::with_player(state, actor, |player| {
        if let Some(used) = model::field_mut(player, "used") {
            model::set(used, "moonchildResolved", Value::Bool(true));
        } else {
            model::set(
                player,
                "used",
                model::object(vec![("moonchildResolved", Value::Bool(true))]),
            );
        }
    });
}

fn resolved_state(player: &Value) -> bool {
    model::get(player, "used")
        .and_then(|used| model::boolean(used, "moonchildResolved"))
        .unwrap_or(false)
}

fn used_field(state: &State, actor: &Wtf16, name: &str) -> Option<Value> {
    model::player(state, actor)
        .and_then(|player| model::get(player, "used"))
        .and_then(|used| model::get(used, name))
        .cloned()
}

/// The player's real alignment: the stored `team` wins over the printed team.
fn is_good(state: &State, id: &Wtf16) -> bool {
    let stored = model::player(state, id)
        .and_then(|player| model::string(player, "team"))
        .and_then(|value| value.to_utf8().ok());
    match stored.as_deref() {
        Some(team) => team == "good",
        None => model::team_of_player(state, id).is_some_and(|team| team.is_good()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tb::model::{self, set, text_value};
    use crate::tb::night::{StepProblem, build_queue, complete_step, night_queue, start_night};
    use crate::tb::setup::tests_support::game;

    const ROLES: [&str; 5] = ["moonchild", "chambermaid", "tinker", "gossip", "po"];

    fn id(raw: &str) -> Wtf16 {
        Wtf16::from_utf8(raw)
    }

    fn context(state: &State) -> ExecutionContext {
        ExecutionContext::new(
            Wtf16::from_utf8("cmd"),
            Wtf16::from_utf8("2026-12-02T00:00:00.000Z"),
            Wtf16::from_utf8(crate::command::RULESET_VERSION),
            &Wtf16::from_utf8("fp"),
            state,
        )
    }

    fn moonchild_night() -> (State, ExecutionContext) {
        let mut state = game(5, &ROLES);
        let assign = |state: &mut State, seat: &str, role: &str, team: &str| {
            model::with_player(state, &id(seat), |player| {
                set(player, "roleId", text_value(role));
                set(player, "team", text_value(team));
            });
        };
        assign(&mut state, "1", "moonchild", "good");
        assign(&mut state, "2", "chambermaid", "good");
        assign(&mut state, "3", "tinker", "good");
        assign(&mut state, "4", "gossip", "good");
        assign(&mut state, "5", "po", "evil");
        model::with_state_object(&mut state, |root| {
            set(
                root,
                "script",
                model::object(vec![
                    ("id", text_value("bmr")),
                    ("name", text_value("Bad Moon Rising")),
                    ("edition", text_value("bmr")),
                    (
                        "roles",
                        Value::Array(ROLES.iter().map(|role| text_value(role)).collect()),
                    ),
                ]),
            );
            set(
                root,
                "night",
                model::object(vec![
                    ("number", Value::Number(2.0)),
                    ("queue", Value::Array(Vec::new())),
                ]),
            );
            set(
                root,
                "day",
                model::object(vec![
                    ("number", Value::Number(2.0)),
                    ("morning", Value::Array(Vec::new())),
                    ("nominations", Value::Array(Vec::new())),
                    ("activeNominationId", Value::Null),
                    ("execution", Value::Null),
                    ("ended", Value::Bool(false)),
                    ("open", Value::Bool(true)),
                ]),
            );
            set(root, "deaths", Value::Array(Vec::new()));
            set(root, "executions", Value::Array(Vec::new()));
            set(root, "effects", Value::Array(Vec::new()));
        });
        model::set_text(&mut state, "phase", "night");
        kill(&mut state, "1");
        let mut context = context(&state);
        start_night(&mut state, &mut context).unwrap();
        (state, context)
    }

    fn kill(state: &mut State, seat: &str) {
        model::with_player(state, &id(seat), |player| {
            set(player, "alive", Value::Bool(false));
            set(
                player,
                "deadAt",
                model::object(vec![
                    ("phase", text_value("night")),
                    ("number", Value::Number(1.0)),
                ]),
            );
        });
    }

    fn step(state: &State) -> Value {
        night_queue(state)
            .into_iter()
            .find(|step| model::string_eq(step, "roleId", "moonchild"))
            .expect("the dead Moonchild is queued on the next night")
    }

    fn complete(
        state: &mut State,
        context: &mut ExecutionContext,
        target: Option<&str>,
    ) -> Result<Value, StepProblem> {
        let key = model::string(&step(state), "key")
            .unwrap()
            .to_utf8()
            .unwrap();
        let targets = target
            .map(|target| Value::Array(vec![text_value(target)]))
            .unwrap_or(Value::Array(Vec::new()));
        complete_step(
            state,
            context,
            &key,
            &model::object(vec![("targetIds", targets)]),
        )
    }

    #[test]
    fn a_good_moonchild_choice_kills_the_chosen_good_player_at_night() {
        let (mut state, mut context) = moonchild_night();
        let chosen = id("2");

        complete(&mut state, &mut context, Some("2")).unwrap();

        assert!(!model::is_alive(&state, &chosen));
        assert!(
            model::array(state.value(), "deaths")
                .iter()
                .any(|death| model::string(death, "playerId").as_ref() == Some(&chosen))
        );
        assert_eq!(recorded_target(&state, &id("1")), Some(chosen));
    }

    #[test]
    fn an_evil_chosen_player_does_nothing() {
        let (mut state, mut context) = moonchild_night();

        complete(&mut state, &mut context, Some("5")).unwrap();

        assert!(model::is_alive(&state, &id("5")));
        assert!(resolved(&state, &id("1")));
    }

    #[test]
    fn an_evil_moonchild_does_nothing() {
        let (mut state, mut context) = moonchild_night();
        model::with_player(&mut state, &id("1"), |player| {
            set(player, "team", text_value("evil"));
        });

        complete(&mut state, &mut context, Some("2")).unwrap();

        assert!(model::is_alive(&state, &id("2")));
        assert!(resolved(&state, &id("1")));
    }

    #[test]
    fn no_choice_kills_nobody() {
        let (mut state, mut context) = moonchild_night();

        let error = complete(&mut state, &mut context, None).unwrap_err();
        match error {
            StepProblem::Rejected { error_code, .. } => assert_eq!(error_code, "error.39"),
            other => panic!("expected a rejection, got {other:?}"),
        }
        assert!(model::is_alive(&state, &id("2")));
        assert!(!resolved(&state, &id("1")));
    }

    #[test]
    fn the_public_choice_is_recorded_on_the_step() {
        let (mut state, mut context) = moonchild_night();

        complete(&mut state, &mut context, Some("2")).unwrap();

        let (_, completed) = night_queue(&state)
            .into_iter()
            .enumerate()
            .find(|(_, step)| model::string_eq(step, "roleId", "moonchild"))
            .unwrap();
        let targets = model::string_ids(model::array(&completed, "targetIds"));
        assert_eq!(targets, vec![id("2")]);
    }

    #[test]
    fn the_moonchilds_own_death_does_not_trigger_twice() {
        let (mut state, mut context) = moonchild_night();
        complete(&mut state, &mut context, Some("2")).unwrap();
        let deaths = model::array(state.value(), "deaths").len();

        assert!(pending(&state).is_none());
        assert!(
            build_queue(&state)
                .iter()
                .all(|step| !model::string_eq(step, "roleId", "moonchild")),
            "a resolved Moonchild does not wake again"
        );
        assert_eq!(model::array(state.value(), "deaths").len(), deaths);
    }
}

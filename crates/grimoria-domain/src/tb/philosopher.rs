//! The Philosopher (`r2421`, Sects & Violets).
//!
//! Pinned source: `docs/official/wiki/Philosopher.r2421.wikitext`.
//! TypeScript reference: `src/core/roles/philosopher/role.ts` and
//! `src/core/engine/sv.ts` (`philosopherAbilityStep`).
//!
//! "Once per game, at night, choose a good character not in play: gain that
//! ability." The chosen character is stored on the seat as
//! `used.philosopherAbility`; the Philosopher never becomes that character.
//! The night queue then inserts the borrowed ability's wake at the chosen
//! character's printed slot. A drunk or poisoned Philosopher spends the
//! ability without gaining anything, and a chosen character already held by a
//! seat is rejected.

use grimoria_wire::{Value, Wtf16};

use crate::state::State;

use super::model::{self, object, set, text_value};

/// The step note key shared with the pinned text.
pub const NOTE_KEY: &str = "note.philosopherAbility";

/// Why a Philosopher choice is illegal.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Problem {
    pub error_code: &'static str,
    pub reason: String,
}

impl Problem {
    fn new(error_code: &'static str, reason: &str) -> Self {
        Self {
            error_code,
            reason: reason.to_string(),
        }
    }
}

/// What a completed Philosopher step produced.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The ability was gained and the borrowed wake may be queued.
    Gained,
    /// The ability was spent but had no effect (drunk or poisoned).
    Impaired,
}

/// The ability borrowed from the Philosopher, if any.
pub fn borrowed(state: &State, actor: &Wtf16) -> Option<String> {
    model::player(state, actor)
        .and_then(|player| model::get(player, "used"))
        .and_then(|used| model::string(used, "philosopherAbility"))
        .and_then(|value| value.to_utf8().ok())
}

/// Whether the once-per-game ability is already spent.
pub fn spent(state: &State, actor: &Wtf16) -> bool {
    model::used_flag(state, actor, "philosopher")
}

/// Whether any seat already holds the chosen character.
fn in_play(state: &State, character: &str) -> bool {
    model::ordered(state)
        .into_iter()
        .any(|(_, player)| model::role_of(&player).as_deref() == Some(character))
}

/// Validates the chosen character before anything is spent.
pub fn choice_problem(state: &State, actor: &Wtf16, character: &str) -> Option<Problem> {
    if spent(state, actor) {
        return Some(Problem::new(
            "error.30",
            "Философ уже использовал свою способность.",
        ));
    }
    let Some(definition) = crate::registry::character(character) else {
        return Some(Problem::new("error.31", "Персонаж не найден."));
    };
    if !definition.team.is_good() {
        return Some(Problem::new("error.2", "Выберите доброго персонажа."));
    }
    None
}

/// Records the choice. The once-per-game flag is spent even when impaired;
/// only an unimpaired Philosopher actually gains the borrowed ability.
pub fn resolve(state: &mut State, actor: &Wtf16, character: &str) -> Result<Outcome, Problem> {
    if let Some(problem) = choice_problem(state, actor, character) {
        return Err(problem);
    }
    model::mark_used(state, actor, "philosopher");
    if crate::effects::is_impaired(state, actor, crate::effects::state_at(state)) {
        return Ok(Outcome::Impaired);
    }
    model::with_player(state, actor, |player| {
        let mut used = model::get(player, "used")
            .cloned()
            .unwrap_or_else(|| object(Vec::new()));
        set(&mut used, "philosopherAbility", text_value(character));
        set(player, "used", used);
    });
    if in_play(state, character) {
        // Philosopher r2421: a chosen in-play character's holder is drunk
        // until dusk.
        let at = crate::effects::state_at(state);
        let night = model::night_number(state).max(1);
        let expires = crate::effects::DeadAt {
            phase: crate::effects::AtPhase::Night,
            number: night + 1,
        };
        let holders: Vec<Wtf16> = model::ordered(state)
            .into_iter()
            .filter(|(_, player)| model::role_of(player).as_deref() == Some(character))
            .map(|(id, _)| id)
            .collect();
        for holder in holders {
            crate::effects::add_player_effect(state, "drunk", actor, &holder, at, Some(expires));
        }
    }
    Ok(Outcome::Gained)
}

#[cfg(test)]
mod tests {
    use grimoria_wire::Value;

    use super::*;
    use crate::kernel::ExecutionContext;
    use crate::tb::model::{self, object, set, text_value};
    use crate::tb::night::{build_queue, complete_step, night_queue, start_night};
    use crate::tb::setup::tests_support::game;

    const ROLES: [&str; 7] = [
        "philosopher",
        "dreamer",
        "oracle",
        "chef",
        "clockmaker",
        "artist",
        "fanggu",
    ];

    fn w(text: &str) -> Wtf16 {
        Wtf16::from_utf8(text)
    }

    fn assign(state: &mut State, seat: &str, role: &str, team: &str) {
        model::with_player(state, &w(seat), |player| {
            set(player, "name", text_value(&format!("P{seat}")));
            set(player, "roleId", text_value(role));
            set(player, "team", text_value(team));
        });
    }

    /// Seat 1 is the Philosopher, 2 the Dreamer, 3 the Oracle, 4 the Chef and
    /// 5 a Fang Gu. The Clockmaker and the Artist are in the script but not in
    /// play, so they are legal choices.
    fn night_state(night: u32) -> (State, ExecutionContext) {
        let mut state = game(5, &ROLES);
        assign(&mut state, "1", "philosopher", "good");
        assign(&mut state, "2", "dreamer", "good");
        assign(&mut state, "3", "oracle", "good");
        assign(&mut state, "4", "chef", "good");
        assign(&mut state, "5", "fanggu", "evil");
        model::with_state_object(&mut state, |root| {
            set(
                root,
                "script",
                object(vec![
                    ("id", text_value("snv")),
                    ("name", text_value("Sects & Violets")),
                    ("edition", text_value("snv")),
                    (
                        "roles",
                        Value::Array(ROLES.iter().map(|role| text_value(role)).collect()),
                    ),
                ]),
            );
            set(
                root,
                "night",
                object(vec![
                    ("number", Value::Number(f64::from(night))),
                    ("queue", Value::Array(Vec::new())),
                ]),
            );
            set(
                root,
                "day",
                object(vec![("number", Value::Number(f64::from(night)))]),
            );
            set(root, "deaths", Value::Array(Vec::new()));
            set(root, "executions", Value::Array(Vec::new()));
            set(root, "effects", Value::Array(Vec::new()));
        });
        model::set_text(&mut state, "phase", "night");
        let mut context = ExecutionContext::new(
            w("cmd"),
            w("2026-12-02T00:00:00.000Z"),
            w(crate::command::RULESET_VERSION),
            &w("fp"),
            &state,
        );
        start_night(&mut state, &mut context).unwrap();
        (state, context)
    }

    fn philosopher_step(state: &State) -> (Value, String) {
        let step = night_queue(state)
            .into_iter()
            .find(|step| model::string_eq(step, "roleId", "philosopher"))
            .expect("the Philosopher wakes");
        let key = model::string(&step, "key")
            .and_then(|key| key.to_utf8().ok())
            .expect("the step has a key");
        (step, key)
    }

    fn options(character: &str) -> Value {
        object(vec![(
            "given",
            object(vec![("character", text_value(character))]),
        )])
    }

    fn borrow(
        state: &mut State,
        context: &mut ExecutionContext,
        character: &str,
    ) -> Result<Value, crate::tb::night::StepProblem> {
        let (_, key) = philosopher_step(state);
        complete_step(state, context, &key, &options(character))
    }

    fn add_drunk(state: &mut State, target: &str) {
        model::with_state_object(state, |root| {
            set(
                root,
                "effects",
                Value::Array(vec![object(vec![
                    ("id", text_value("eff-drunk")),
                    ("kind", text_value("drunk")),
                    ("sourceId", text_value("2")),
                    ("targetId", text_value(target)),
                    (
                        "start",
                        object(vec![
                            ("phase", text_value("night")),
                            ("number", Value::Number(1.0)),
                        ]),
                    ),
                    ("active", Value::Bool(true)),
                ])]),
            );
        });
    }

    #[test]
    fn the_borrowed_ability_is_recorded_and_spent() {
        let (mut state, mut context) = night_state(1);

        let completed = borrow(&mut state, &mut context, "clockmaker").unwrap();

        assert_eq!(
            super::borrowed(&state, &w("1")),
            Some("clockmaker".to_string())
        );
        assert!(spent(&state, &w("1")));
        assert_eq!(
            model::get(&completed, "given").and_then(|given| model::string(given, "character")),
            Some(w("clockmaker"))
        );
    }

    #[test]
    fn the_borrowed_wake_is_inserted_at_the_chosen_slot() {
        let (mut state, mut context) = night_state(1);
        borrow(&mut state, &mut context, "clockmaker").unwrap();

        let queue = night_queue(&state);
        let philosopher = queue
            .iter()
            .find(|step| model::string_eq(step, "roleId", "philosopher"))
            .expect("the Philosopher step stays");
        let borrowed = queue
            .iter()
            .find(|step| {
                model::string_eq(step, "roleId", "clockmaker")
                    && model::string(step, "actorId").as_ref() == Some(&w("1"))
            })
            .expect("the borrowed Clockmaker wakes");
        let dreamer = queue
            .iter()
            .find(|step| model::string_eq(step, "roleId", "dreamer"))
            .expect("the Dreamer wakes");
        assert!(
            model::number(borrowed, "order").unwrap()
                > model::number(philosopher, "order").unwrap(),
            "the borrowed wake follows the Philosopher"
        );
        assert!(
            model::number(borrowed, "order").unwrap() < model::number(dreamer, "order").unwrap(),
            "the borrowed Clockmaker wakes in its own slot"
        );
        assert_eq!(model::string(borrowed, "infoKind"), Some(w("number")));

        // The marker rebuilds the same wake on a later queue build.
        assert!(build_queue(&state).iter().any(|step| {
            model::string_eq(step, "roleId", "clockmaker")
                && model::string(step, "actorId").as_ref() == Some(&w("1"))
        }));
    }

    #[test]
    fn an_in_play_character_is_gained_and_its_holder_is_drunk() {
        let (mut state, mut context) = night_state(1);

        borrow(&mut state, &mut context, "dreamer").unwrap();

        assert!(spent(&state, &w("1")));
        assert_eq!(super::borrowed(&state, &w("1")).as_deref(), Some("dreamer"));
        assert!(crate::effects::is_impaired(
            &state,
            &w("2"),
            crate::effects::state_at(&state)
        ));
    }

    #[test]
    fn a_drunk_philosopher_spends_without_gaining_the_ability() {
        let (mut state, mut context) = night_state(1);
        add_drunk(&mut state, "1");

        borrow(&mut state, &mut context, "clockmaker").unwrap();

        assert!(spent(&state, &w("1")));
        assert_eq!(super::borrowed(&state, &w("1")), None);
        assert!(night_queue(&state).iter().all(|step| {
            !(model::string_eq(step, "roleId", "clockmaker")
                && model::string(step, "actorId").as_ref() == Some(&w("1")))
        }));
    }

    #[test]
    fn the_ability_is_once_per_game() {
        let (mut state, mut context) = night_state(1);
        borrow(&mut state, &mut context, "clockmaker").unwrap();

        // A spent Philosopher never wakes again.
        assert!(build_queue(&state).iter().all(|step| !model::string_eq(
            step,
            "roleId",
            "philosopher"
        )));

        // A stale step left in the queue is refused too.
        let (mut stale, mut stale_context) = night_state(2);
        let (_, key) = philosopher_step(&stale);
        model::mark_used(&mut stale, &w("1"), "philosopher");
        let problem = complete_step(&mut stale, &mut stale_context, &key, &options("clockmaker"))
            .expect_err("a spent Philosopher cannot choose again");
        match problem {
            crate::tb::night::StepProblem::Rejected { error_code, .. } => {
                assert_eq!(error_code, "error.30");
            }
            other => panic!("expected a rejection, got {other:?}"),
        }
    }
}

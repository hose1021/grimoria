//! Shared post-command lifecycle checks.

use crate::effects::{CYCLIC_EFFECT_DEPENDENCY, GraphResult, effect_graph, state_at};
use crate::invariants::check_invariants;
use crate::state::State;

/// Runs effect resolution and structural invariants on the committed draft.
pub fn post_command(state: &State) -> Result<(), Vec<String>> {
    match effect_graph(state, state_at(state)) {
        GraphResult::Ok(_) => {}
        GraphResult::Cyclic { effect_ids } => {
            return Err(vec![format!(
                "{CYCLIC_EFFECT_DEPENDENCY}: {}",
                effect_ids.join(",")
            )]);
        }
    }
    let errors = check_invariants(state);
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

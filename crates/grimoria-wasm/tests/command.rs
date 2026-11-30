#![cfg(target_arch = "wasm32")]

use grimoria_wire::Value;
use wasm_bindgen_test::*;

const BASE: &str =
    r#"{"v":4,"phase":"day","notes":"old","applied":{},"journal":{"base":null,"entries":[]}}"#;
const INPUTS: &str = r#"{"timestamp":"2026-11-28T00:00:00.000Z","seed":"seed-1","id":"fallback"}"#;
const DEFERRED: &str = r#"{"v":4,"phase":"day","notes":"old","applied":{},"journal":{"base":null,"entries":[]},"effects":[{"id":"vig","kind":"drunk","vigormortis":true,"start":{"phase":"night","number":1},"active":true}]}"#;
const CYCLIC: &str = r#"{"v":4,"phase":"night","night":{"number":2},"players":{"1":{"id":"1","roleId":"imp","alive":true},"2":{"id":"2","roleId":"poisoner","alive":true}},"order":["1","2"],"script":{"roles":["imp","poisoner"]},"day":{"number":1,"nominations":[],"morning":[],"activeNominationId":null,"execution":null,"ended":false,"open":false},"deaths":[],"executions":[],"effects":[{"id":"a","kind":"poison","sourceId":"1","targetId":"2","start":{"phase":"night","number":1},"active":true},{"id":"b","kind":"poison","sourceId":"2","targetId":"1","start":{"phase":"night","number":1},"active":true}],"journal":{"base":null,"entries":[]},"applied":{}}"#;
const DEAD_SOURCE: &str = r#"{"v":4,"phase":"night","night":{"number":2},"day":{"number":1,"nominations":[],"morning":[],"activeNominationId":null,"execution":null,"ended":false,"open":false},"deaths":[],"executions":[],"players":{"1":{"id":"1","roleId":"monk","alive":false,"team":"good"},"2":{"id":"2","roleId":"imp","alive":true,"team":"evil"},"3":{"id":"3","roleId":"chef","alive":true,"team":"good"},"4":{"id":"4","roleId":"soldier","alive":true,"team":"good"}},"order":["1","2","3","4"],"script":{"roles":["poisoner","imp","chef","soldier"]},"effects":[{"id":"guard","kind":"protected","sourceId":"1","targetId":"3","start":{"phase":"night","number":1},"active":true}]}"#;

fn field<'a>(value: &'a Value, name: &str) -> Option<&'a Value> {
    let Value::Object(entries) = value else {
        return None;
    };
    entries
        .iter()
        .find(|(key, _)| key.to_utf8().as_deref() == Ok(name))
        .map(|(_, value)| value)
}

fn error_code(value: &Value) -> Option<String> {
    match field(value, "errorCode") {
        Some(Value::String(code)) => code.to_utf8().ok(),
        _ => None,
    }
}

#[wasm_bindgen_test]
fn execution_queries_reject_unsupported_state() {
    let graph = Value::parse(&grimoria_wasm::effect_graph(DEFERRED, "")).unwrap();
    assert_eq!(error_code(&graph).as_deref(), Some("unsupported-state"));

    let impaired = Value::parse(&grimoria_wasm::is_impaired(DEFERRED, "\"1\"", "")).unwrap();
    assert_eq!(error_code(&impaired).as_deref(), Some("unsupported-state"));
}

#[wasm_bindgen_test]
fn queries_accept_a_structurally_valid_snapshot_without_catalog_invariants() {
    let active = Value::parse(&grimoria_wasm::effect_active(DEAD_SOURCE, "\"guard\"", "")).unwrap();
    assert_eq!(error_code(&active), None);
}

#[wasm_bindgen_test]
fn diagnostics_still_inspect_unsupported_state() {
    let diagnostic = Value::parse(&grimoria_wasm::lifecycle_check(DEFERRED)).unwrap();
    assert_ne!(
        error_code(&diagnostic).as_deref(),
        Some("unsupported-state")
    );
    let invariants = Value::parse(&grimoria_wasm::invariants_check(DEFERRED)).unwrap();
    assert_ne!(
        error_code(&invariants).as_deref(),
        Some("unsupported-state")
    );
}

#[wasm_bindgen_test]
fn cyclic_execution_queries_fail_closed() {
    for output in [
        grimoria_wasm::is_impaired(CYCLIC, "\"1\"", ""),
        grimoria_wasm::soldier_safe(CYCLIC, "\"1\"", ""),
        grimoria_wasm::mayor_redirects(CYCLIC, "\"2\"", ""),
        grimoria_wasm::effect_graph(CYCLIC, ""),
    ] {
        let value = Value::parse(&output).unwrap();
        assert_eq!(
            error_code(&value).as_deref(),
            Some("CYCLIC_EFFECT_DEPENDENCY")
        );
    }
}

#[wasm_bindgen_test]
fn rejected_apply_leaves_the_wire_state_unchanged() {
    let command = r#"{"id":"notes-1","type":"setNotes","payload":{"notes":1}}"#;
    let output = Value::parse(&grimoria_wasm::dispatch(
        1,
        "apply_command",
        BASE,
        command,
        INPUTS,
    ))
    .unwrap();
    let result = field(&output, "result").expect("result exists");
    assert_eq!(error_code(result).as_deref(), Some("command-payload-type"));
    let state = field(&output, "state").expect("state exists");
    assert_eq!(state.to_wire(), Value::parse(BASE).unwrap().to_wire());
}

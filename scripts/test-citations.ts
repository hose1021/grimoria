// TAP parsing for cited-test checks: a rule stands on one named test, not on
// its file's exit status. The findings register may hold red cases in a file
// that a verified rule cites, so only the cited TAP entry decides the citation.

export interface Citation {
  file: string;
  name: string;
}

/** Map each top-level TAP test name to whether it passed. */
export function parseTapOutcomes(output: string): Map<string, boolean> {
  const outcomes = new Map<string, boolean>();

  for (const line of output.split("\n")) {
    const match = /^(not ok|ok) \d+ - (.*)$/.exec(line);

    if (!match) continue;
    // Node's TAP reporter escapes hash (a TAP directive delimiter) and literal
    // backslashes. Decode those escapes once, preserving distinct \# and # names.
    // It renders controls and literal backslash-control spellings identically;
    // such ambiguous titles cannot establish exact source identity.
    const name = match[2].replace(/\\([\\#])/g, "$1");

    if (/\\[nrtbfv]/.test(name)) continue;
    outcomes.set(name, match[1] === "ok");
  }

  return outcomes;
}

/** Null when the cited test ran and passed; otherwise the failure message. */
export function citationFailure(
  ruleId: string,
  citation: Citation,
  outcomes: Map<string, boolean>,
): string | null {
  const passed = outcomes.get(citation.name);

  if (passed === true) return null;

  return passed === false
    ? `${ruleId} cites ${citation.file} "${citation.name}", which does not pass`
    : `${ruleId} cites ${citation.file} "${citation.name}", which did not run`;
}

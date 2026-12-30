// Shared UI primitives. Never interpolate unescaped user data into markup.
const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

type EscapeKey = keyof typeof ESCAPES;

const isEscapeKey = (character: string): character is EscapeKey => character in ESCAPES;

export function esc(value: ExternalValue): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) =>
    isEscapeKey(character) ? ESCAPES[character] : character,
  );
}

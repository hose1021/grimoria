// The notes room keeps production state.notes as one string. Blank lines
// separate cards for display and edit; joining them back changes nothing else.
export const NOTES_LIMIT = 4000;

export function splitNoteCards(text: string): string[] {
  if (!text) return [];

  return text.split(/\r?\n[ \t]*\r?\n/).filter((part) => part.trim().length > 0);
}

export function joinNoteCards(cards: readonly string[]): string {
  return cards.join("\n\n");
}

export function appendNoteCard(text: string, next: string): string {
  return joinNoteCards([...splitNoteCards(text), next]);
}

export function replaceNoteCard(text: string, index: number, next: string): string {
  const cards = splitNoteCards(text);

  if (index < 0 || index >= cards.length) return text;
  cards[index] = next;

  return joinNoteCards(cards);
}

export function removeNoteCard(text: string, index: number): string {
  const cards = splitNoteCards(text);

  if (index < 0 || index >= cards.length) return text;
  cards.splice(index, 1);

  return joinNoteCards(cards);
}

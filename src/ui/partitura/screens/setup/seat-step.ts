// Pure geometry and highlight state for the Partitura seat-order step. The
// screen renders these values; it never derives a rule from the ring.

export interface RingPoint {
  x: number;
  y: number;
}

const RING_RADIUS = 40;

/** Seat centres around a unit circle, clockwise from the top. */
export function ringPositions(count: number): RingPoint[] {
  if (count <= 0) return [];

  return Array.from({ length: count }, (_, index) => {
    const angle = ((-90 + index * (360 / count)) * Math.PI) / 180;

    return {
      x: 50 + RING_RADIUS * Math.cos(angle),
      y: 50 + RING_RADIUS * Math.sin(angle),
    };
  });
}

/** Swap two positions in the local order draft; an out-of-range no-op copies. */
export function swapOrderAt(order: readonly string[], from: number, to: number) {
  const next = order.slice();

  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= order.length ||
    to >= order.length ||
    next[from] === undefined ||
    next[to] === undefined
  ) {
    return { order: next, changed: false };
  }

  const held = next[from]!;

  next[from] = next[to]!;
  next[to] = held;

  return { order: next, changed: true };
}

/** Move one seat to an adjacent index without wrapping past an edge. */
export function moveOrderBy(order: readonly string[], index: number, delta: -1 | 1) {
  const to = index + delta;

  if (index < 0 || index >= order.length || to < 0 || to >= order.length) {
    return { order: order.slice(), to: null, changed: false };
  }

  const result = swapOrderAt(order, index, to);

  return { order: result.order, to: result.changed ? to : null, changed: result.changed };
}

/** Players whose current draft positions differ from the published order. */
export function changedSeatIds(
  published: readonly string[],
  draft: readonly string[],
): Set<string> {
  const changed = new Set<string>();
  const length = Math.max(published.length, draft.length);

  for (let index = 0; index < length; index += 1) {
    if (published[index] === draft[index]) continue;

    const before = published[index];
    const after = draft[index];

    if (before) changed.add(before);

    if (after) changed.add(after);
  }

  return changed;
}

export interface SeatHighlightsInput {
  selectedId: string | null;
  movingId: string | null;
  activeId: string | null;
  changed: ReadonlySet<string>;
}

export interface SeatHighlights {
  selected: boolean;
  moving: boolean;
  active: boolean;
  changed: boolean;
}

export function seatHighlights(id: string, input: SeatHighlightsInput): SeatHighlights {
  return {
    selected: input.selectedId === id,
    moving: input.movingId === id,
    active: input.activeId === id,
    changed: input.changed.has(id),
  };
}

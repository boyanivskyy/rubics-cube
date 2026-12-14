import { Axis, CubeMove } from './types';

function normalizeTurns(total: number): 0 | 1 | -1 | 2 {
  const mod = ((total % 4) + 4) % 4;
  if (mod === 0) return 0;
  if (mod === 1) return 1;
  if (mod === 2) return 2;
  return -1;
}

export function invertMove(move: CubeMove): CubeMove {
  return {
    axis: move.axis,
    layer: move.layer,
    turns: move.turns === 2 ? 2 : (move.turns === 1 ? -1 : 1),
  };
}

/**
 * Optimizes a move sequence by:
 * 1. Grouping consecutive runs of moves on the same axis (since parallel slices commute!)
 * 2. Summing turns per layer modulo 4 and discarding no-ops
 * 3. Repeating until no further cancellations occur
 */
export function optimizeMoves(moves: CubeMove[]): CubeMove[] {
  let current = moves.map((m) => ({ ...m }));
  let changed = true;

  while (changed) {
    changed = false;
    const next: CubeMove[] = [];
    let i = 0;

    while (i < current.length) {
      const axis = current[i].axis;
      // Collect contiguous block on the same axis (all parallel layers commute)
      const layerTotals = new Map<number, number>();
      const layerOrder: number[] = [];
      let blockCount = 0;

      while (i < current.length && current[i].axis === axis) {
        const m = current[i];
        if (!layerTotals.has(m.layer)) {
          layerTotals.set(m.layer, 0);
          layerOrder.push(m.layer);
        }
        layerTotals.set(m.layer, (layerTotals.get(m.layer) ?? 0) + m.turns);
        blockCount++;
        i++;
      }

      const reducedBlock: CubeMove[] = [];
      for (const layer of layerOrder) {
        const turns = normalizeTurns(layerTotals.get(layer) ?? 0);
        if (turns !== 0) {
          reducedBlock.push({ axis, layer, turns });
        }
      }

      if (reducedBlock.length !== blockCount) {
        changed = true;
      }

      next.push(...reducedBlock);
    }

    current = next;
  }

  return current;
}

/**
 * Computes an optimized solving sequence from a move history starting at solved state.
 */
export function computeSolveSequence(history: CubeMove[]): CubeMove[] {
  const reversed = [...history].reverse().map(invertMove);
  return optimizeMoves(reversed);
}

/**
 * Generates a visually dynamic, non-redundant scramble tailored to the cube size.
 */
export function generateScramble(size: number, customLength?: number): CubeMove[] {
  const length =
    customLength ??
    Math.min(60, Math.max(12, Math.round(size * 6 + 4)));

  const axes: Axis[] = ['x', 'y', 'z'];
  const turnsChoices: Array<1 | -1 | 2> = [1, -1, 1, -1, 2];
  const moves: CubeMove[] = [];

  let prevAxis: Axis | null = null;
  let prevLayer: number | null = null;

  for (let i = 0; i < length; i++) {
    // Pick a different axis most of the time so the scramble feels crisp and energetic
    const candidateAxes: Axis[] =
      prevAxis && Math.random() < 0.82
        ? axes.filter((a) => a !== prevAxis)
        : axes;
    const axis: Axis =
      candidateAxes[Math.floor(Math.random() * candidateAxes.length)];

    let layer = Math.floor(Math.random() * size);
    if (axis === prevAxis && layer === prevLayer) {
      layer = (layer + 1 + Math.floor(Math.random() * (size - 1))) % size;
    }

    const turns = turnsChoices[Math.floor(Math.random() * turnsChoices.length)];
    moves.push({ axis, layer, turns });
    prevAxis = axis;
    prevLayer = layer;
  }

  return moves;
}

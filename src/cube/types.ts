export type Axis = 'x' | 'y' | 'z';

export type StudioTheme = 'obsidian' | 'alabaster';

export type LearningStyle = 'guided' | 'coop';

export interface CubeMove {
  axis: Axis;
  /** Layer index from 0 to size - 1 (0 = negative side: L/D/B, size-1 = positive side: R/U/F) */
  layer: number;
  /** Number of 90-degree turns around the positive axis: 1 (+90deg), -1 (-90deg), or 2 (180deg) */
  turns: 1 | -1 | 2;
}

export interface SolverProgress {
  active: boolean;
  paused: boolean;
  totalSteps: number;
  currentStep: number;
  moves: CubeMove[];
}

export interface LearningProgress {
  active: boolean;
  style: LearningStyle;
  turnOwner: 'user' | 'app';
  targetMove: CubeMove | null;
  targetNotation: string | null;
  targetInstruction: string | null;
  remainingSteps: number;
  totalSteps: number;
  completedByUser: number;
  completedByApp: number;
  streak: number;
  feedback: 'idle' | 'correct' | 'wrong' | 'app_turn';
}

export interface CubeSnapshot {
  size: number;
  isSolved: boolean;
  isScrambled: boolean;
  isAnimating: boolean;
  isScrambling: boolean;
  moveCount: number;
  canUndo: boolean;
  canRedo: boolean;
  historyLength: number;
  solver: SolverProgress;
  learning?: LearningProgress;
  lastMoveNotation: string | null;
  recentNotations: string[];
  solvedTrigger: number;
}

/**
 * Convert a CubeMove to human-readable Rubik's notation for any N×N×N cube.
 */
export function moveToNotation(move: CubeMove, size: number): string {
  const { axis, layer, turns } = move;
  const maxIdx = size - 1;
  const mid = (size - 1) / 2;

  let base: string;
  let depth = 1;
  let cwSign: 1 | -1 = -1;

  if (axis === 'x') {
    if (layer >= mid) {
      base = 'R';
      depth = maxIdx - layer + 1;
      cwSign = -1;
    } else {
      base = 'L';
      depth = layer + 1;
      cwSign = 1;
    }
  } else if (axis === 'y') {
    if (layer >= mid) {
      base = 'U';
      depth = maxIdx - layer + 1;
      cwSign = -1;
    } else {
      base = 'D';
      depth = layer + 1;
      cwSign = 1;
    }
  } else {
    if (layer >= mid) {
      base = 'F';
      depth = maxIdx - layer + 1;
      cwSign = -1;
    } else {
      base = 'B';
      depth = layer + 1;
      cwSign = 1;
    }
  }

  if (size % 2 === 1 && layer === Math.floor(size / 2)) {
    if (axis === 'x') {
      base = 'M';
      cwSign = 1;
    } else if (axis === 'y') {
      base = 'E';
      cwSign = 1;
    } else {
      base = 'S';
      cwSign = -1;
    }
    depth = 1;
  }

  const prefix = depth > 1 ? `${depth}` : '';
  const suffix = turns === 2 ? '2' : turns === cwSign ? '' : "'";
  return `${prefix}${base}${suffix}`;
}

/**
 * Convert a CubeMove into a clear, friendly plain-English coaching instruction.
 */
export function moveToInstruction(move: CubeMove, size: number): string {
  const { axis, layer, turns } = move;
  const maxIdx = size - 1;
  const mid = (size - 1) / 2;

  let sliceName = '';
  let cwSign: 1 | -1 = -1;

  if (size % 2 === 1 && layer === Math.floor(size / 2)) {
    sliceName =
      axis === 'x'
        ? 'Middle vertical slice'
        : axis === 'y'
          ? 'Middle horizontal slice'
          : 'Standing center slice';
    cwSign = axis === 'z' ? -1 : 1;
  } else if (axis === 'x') {
    if (layer >= mid) {
      const d = maxIdx - layer + 1;
      sliceName = d === 1 ? 'Right face' : `Layer ${d} from Right`;
      cwSign = -1;
    } else {
      const d = layer + 1;
      sliceName = d === 1 ? 'Left face' : `Layer ${d} from Left`;
      cwSign = 1;
    }
  } else if (axis === 'y') {
    if (layer >= mid) {
      const d = maxIdx - layer + 1;
      sliceName = d === 1 ? 'Top face' : `Layer ${d} from Top`;
      cwSign = -1;
    } else {
      const d = layer + 1;
      sliceName = d === 1 ? 'Bottom face' : `Layer ${d} from Bottom`;
      cwSign = 1;
    }
  } else {
    if (layer >= mid) {
      const d = maxIdx - layer + 1;
      sliceName = d === 1 ? 'Front face' : `Layer ${d} from Front`;
      cwSign = -1;
    } else {
      const d = layer + 1;
      sliceName = d === 1 ? 'Back face' : `Layer ${d} from Back`;
      cwSign = 1;
    }
  }

  if (turns === 2) {
    return `Rotate ${sliceName} 180°`;
  }
  const dir = turns === cwSign ? 'clockwise' : 'counter-clockwise';
  return `Turn ${sliceName} ${dir}`;
}

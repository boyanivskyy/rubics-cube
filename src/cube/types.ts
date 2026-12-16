export type Axis = 'x' | 'y' | 'z';

export type StudioTheme = 'obsidian' | 'alabaster';

export interface CubeMove {
  axis: Axis;
  /** Layer index from 0 to size - 1 (0 = negative side: L/D/B, size-1 = positive side: R/U/F) */
  layer: number;
  /** Number of 90-degree turns around the positive axis: 1 (+90deg), -1 (-90deg), or 2 (180deg) */
  turns: 1 | -1 | 2;
}

export interface MoveExplanation {
  notation: string;
  title: string;
  sliceLabel: string;
  directionLabel: string;
  notationMeaning: string;
  dragTip: string;
  keyboardShortcut: string | null;
}

export interface SolverProgress {
  active: boolean;
  paused: boolean;
  totalSteps: number;
  currentStep: number;
  moves: CubeMove[];
}

export type TutorialTab = 'lessons' | 'hints';

export interface TutorialProgress {
  active: boolean;
  tab: TutorialTab;
  lessonIndex: number;
  lessonStepIndex: number;
  lessonCompleted: boolean;
  lessonDemoRunning: boolean;
  show3DHints: boolean;
  autoRotateCamera: boolean;
  targetMove: CubeMove | null;
  explanation: MoveExplanation | null;
  remainingSteps: number;
  totalSteps: number;
  completedSteps: number;
  streak: number;
  feedback: 'idle' | 'correct' | 'wrong' | 'demo';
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
  tutorial: TutorialProgress;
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
 * Produces a rich, beginner-friendly tutorial breakdown for any CubeMove.
 */
export function explainMove(move: CubeMove, size: number): MoveExplanation {
  const notation = moveToNotation(move, size);
  const { axis, layer, turns } = move;
  const maxIdx = size - 1;
  const mid = (size - 1) / 2;

  let baseLetter = '';
  let faceWord = '';
  let sliceLabel = '';
  let depth = 1;
  let cwSign: 1 | -1 = -1;
  let isOuter = false;

  if (size % 2 === 1 && layer === Math.floor(size / 2)) {
    if (axis === 'x') {
      baseLetter = 'M';
      faceWord = 'Middle (vertical)';
      sliceLabel = 'Middle vertical slice';
      cwSign = 1;
    } else if (axis === 'y') {
      baseLetter = 'E';
      faceWord = 'Equatorial (horizontal)';
      sliceLabel = 'Middle horizontal slice';
      cwSign = 1;
    } else {
      baseLetter = 'S';
      faceWord = 'Standing (center)';
      sliceLabel = 'Standing center slice';
      cwSign = -1;
    }
  } else if (axis === 'x') {
    if (layer >= mid) {
      baseLetter = 'R';
      faceWord = 'Right';
      depth = maxIdx - layer + 1;
      isOuter = depth === 1;
      sliceLabel = isOuter ? 'Right face' : `Inner layer ${depth} from Right`;
      cwSign = -1;
    } else {
      baseLetter = 'L';
      faceWord = 'Left';
      depth = layer + 1;
      isOuter = depth === 1;
      sliceLabel = isOuter ? 'Left face' : `Inner layer ${depth} from Left`;
      cwSign = 1;
    }
  } else if (axis === 'y') {
    if (layer >= mid) {
      baseLetter = 'U';
      faceWord = 'Up (Top)';
      depth = maxIdx - layer + 1;
      isOuter = depth === 1;
      sliceLabel = isOuter ? 'Top face' : `Inner layer ${depth} from Top`;
      cwSign = -1;
    } else {
      baseLetter = 'D';
      faceWord = 'Down (Bottom)';
      depth = layer + 1;
      isOuter = depth === 1;
      sliceLabel = isOuter ? 'Bottom face' : `Inner layer ${depth} from Bottom`;
      cwSign = 1;
    }
  } else {
    if (layer >= mid) {
      baseLetter = 'F';
      faceWord = 'Front';
      depth = maxIdx - layer + 1;
      isOuter = depth === 1;
      sliceLabel = isOuter ? 'Front face' : `Inner layer ${depth} from Front`;
      cwSign = -1;
    } else {
      baseLetter = 'B';
      faceWord = 'Back';
      depth = layer + 1;
      isOuter = depth === 1;
      sliceLabel = isOuter ? 'Back face' : `Inner layer ${depth} from Back`;
      cwSign = 1;
    }
  }

  const isClockwise = turns === cwSign;
  const directionLabel =
    turns === 2
      ? '180° half turn'
      : isClockwise
        ? '90° clockwise'
        : '90° counter-clockwise';

  const title =
    turns === 2
      ? `Rotate ${sliceLabel} 180°`
      : `Turn ${sliceLabel} ${isClockwise ? 'clockwise' : 'counter-clockwise'}`;

  // Explain the notation clearly so the user actually learns it
  const depthPart =
    depth > 1 ? `“${depth}” means slice ${depth} inward · ` : '';
  const suffixPart =
    turns === 2
      ? '“2” means a 180° half turn (two 90° clicks).'
      : isClockwise
        ? 'No apostrophe means 90° clockwise facing that side.'
        : 'The apostrophe (′) means 90° counter-clockwise.';
  const notationMeaning = `${depthPart}“${baseLetter}” = ${faceWord}. ${suffixPart}`;

  const dragTip =
    turns === 2
      ? `Drag any tile on the ${sliceLabel.toLowerCase()} twice in the arrow direction (or one long sweep).`
      : `Grab a tile on the ${sliceLabel.toLowerCase()} and drag smoothly along the arrow.`;

  let keyboardShortcut: string | null = null;
  if (isOuter) {
    if (turns === 2) {
      keyboardShortcut = `Press ${baseLetter} twice`;
    } else {
      keyboardShortcut = isClockwise
        ? `Press ${baseLetter}`
        : `Press Shift + ${baseLetter}`;
    }
  }

  return {
    notation,
    title,
    sliceLabel,
    directionLabel,
    notationMeaning,
    dragTip,
    keyboardShortcut,
  };
}

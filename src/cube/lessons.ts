import { CubeMove } from './types';

export type LessonFocusMask =
  | 'all'
  | 'white_cross'
  | 'first_layer'
  | 'first_two_layers';

export type LessonDiagramId =
  | 'overview'
  | 'white-cross'
  | 'white-corners'
  | 'middle-edges'
  | 'yellow-cross'
  | 'align-edges'
  | 'position-corners'
  | 'finish-corners';

export interface LessonMoveStep {
  move: CubeMove;
  /** Short, crystal-clear human label (e.g. "Right ↑", "Top ←") */
  human: string;
  /** Optional chunk label to group moves into memorable rhythms */
  group?: string;
}

export interface TutorialLesson {
  id: string;
  stage: number; // 0 = Basics / Big Picture, 1..7 = Solving Stages
  title: string;
  shortTitle: string;
  diagram: LessonDiagramId;
  focusMask: LessonFocusMask;
  oneLiner: string;
  keyInsight: string;
  /** Empty for Stage 0 (interactive overview) */
  steps: LessonMoveStep[];
}

// 3×3×3 outer face moves (layer 0 = L/D/B, layer 2 = R/U/F)
const R: CubeMove = { axis: 'x', layer: 2, turns: -1 };
const Rp: CubeMove = { axis: 'x', layer: 2, turns: 1 };
const L: CubeMove = { axis: 'x', layer: 0, turns: 1 };
const Lp: CubeMove = { axis: 'x', layer: 0, turns: -1 };
const U: CubeMove = { axis: 'y', layer: 2, turns: -1 };
const Up: CubeMove = { axis: 'y', layer: 2, turns: 1 };
const U2: CubeMove = { axis: 'y', layer: 2, turns: 2 };
const D: CubeMove = { axis: 'y', layer: 0, turns: 1 };
const Dp: CubeMove = { axis: 'y', layer: 0, turns: -1 };
const F: CubeMove = { axis: 'z', layer: 2, turns: -1 };
const Fp: CubeMove = { axis: 'z', layer: 2, turns: 1 };

export const BEGINNER_LESSONS: TutorialLesson[] = [
  {
    id: 'basics',
    stage: 0,
    title: 'How a Cube Works',
    shortTitle: 'Basics',
    diagram: 'overview',
    focusMask: 'all',
    oneLiner:
      'You solve a Rubik’s Cube layer by layer (not face by face): Top → Middle → Bottom.',
    keyInsight:
      'Center pieces never move — they tell you which color belongs on each side. Tap any face below to see how moves work:',
    steps: [],
  },
  {
    id: 'white-cross',
    stage: 1,
    title: '1. The White Cross',
    shortTitle: 'Cross',
    diagram: 'white-cross',
    focusMask: 'white_cross',
    oneLiner:
      'Ignore the greyed-out pieces! First, build a white “+” on top matching each side center.',
    keyInsight:
      'If a white edge is in the right spot on top but flipped upside-down, use these 4 moves to flip it upright:',
    steps: [
      { move: Fp, human: 'Front ↺' },
      { move: U, human: 'Top ←' },
      { move: Lp, human: 'Left ↑' },
      { move: Up, human: 'Top →' },
    ],
  },
  {
    id: 'white-corners',
    stage: 2,
    title: '2. First Layer Corners',
    shortTitle: 'Corners',
    diagram: 'white-corners',
    focusMask: 'first_layer',
    oneLiner:
      'Drop the 4 white corners into place to finish the entire first layer.',
    keyInsight:
      'Learn this 4-move rhythm (“Right Trigger”) — it’s the foundation of the whole cube: Up, Left, Down, Right.',
    steps: [
      { move: R, human: 'Right ↑', group: 'Right Trigger' },
      { move: U, human: 'Top ←', group: 'Right Trigger' },
      { move: Rp, human: 'Right ↓', group: 'Right Trigger' },
      { move: Up, human: 'Top →', group: 'Right Trigger' },
    ],
  },
  {
    id: 'middle-edges',
    stage: 3,
    title: '3. Middle Layer',
    shortTitle: 'Middle',
    diagram: 'middle-edges',
    focusMask: 'first_two_layers',
    oneLiner:
      'Slide the 4 middle-row edges in without breaking your solved white layer.',
    keyInsight:
      'Push the top edge away, lift the corner out with Right Trigger, then tuck both pieces back in together:',
    steps: [
      { move: U, human: 'Top ←', group: 'Pull Out' },
      { move: R, human: 'Right ↑', group: 'Pull Out' },
      { move: Up, human: 'Top →', group: 'Pull Out' },
      { move: Rp, human: 'Right ↓', group: 'Pull Out' },
      { move: Up, human: 'Top →', group: 'Tuck In' },
      { move: Fp, human: 'Front ↺', group: 'Tuck In' },
      { move: U, human: 'Top ←', group: 'Tuck In' },
      { move: F, human: 'Front ↻', group: 'Tuck In' },
    ],
  },
  {
    id: 'yellow-cross',
    stage: 4,
    title: '4. The Yellow Cross',
    shortTitle: 'Top +',
    diagram: 'yellow-cross',
    focusMask: 'all',
    oneLiner:
      'Now flip the top edges into a yellow “+” (Line → Cross).',
    keyInsight:
      'Easy trick: tilt the Front face clockwise, do the 4-move Right Trigger you already know, then tilt Front back!',
    steps: [
      { move: F, human: 'Front ↻', group: 'Tilt' },
      { move: R, human: 'Right ↑', group: 'Right Trigger' },
      { move: U, human: 'Top ←', group: 'Right Trigger' },
      { move: Rp, human: 'Right ↓', group: 'Right Trigger' },
      { move: Up, human: 'Top →', group: 'Right Trigger' },
      { move: Fp, human: 'Front ↺', group: 'Undo Tilt' },
    ],
  },
  {
    id: 'align-edges',
    stage: 5,
    title: '5. Match Side Colors',
    shortTitle: 'Align',
    diagram: 'align-edges',
    focusMask: 'all',
    oneLiner:
      'Rotate the yellow cross edges so each one matches its side center color.',
    keyInsight:
      'This famous pattern (“Sune”) pulls out the right pair, spins the top twice, and drops it back aligned:',
    steps: [
      { move: R, human: 'Right ↑', group: 'Pull Out' },
      { move: U, human: 'Top ←', group: 'Pull Out' },
      { move: Rp, human: 'Right ↓', group: 'Pull Out' },
      { move: U, human: 'Top ←', group: 'Spin & Close' },
      { move: R, human: 'Right ↑', group: 'Spin & Close' },
      { move: U2, human: 'Top 180°', group: 'Spin & Close' },
      { move: Rp, human: 'Right ↓', group: 'Spin & Close' },
    ],
  },
  {
    id: 'position-corners',
    stage: 6,
    title: '6. Place Top Corners',
    shortTitle: 'Place',
    diagram: 'position-corners',
    focusMask: 'all',
    oneLiner:
      'Move the 4 top corners into their correct spots (don’t worry if they’re twisted yet).',
    keyInsight:
      'Notice the symmetry: lift Right, lift Left, then drop Right, drop Left — cycling 3 corners into place:',
    steps: [
      { move: U, human: 'Top ←', group: 'Lift Both' },
      { move: R, human: 'Right ↑', group: 'Lift Both' },
      { move: Up, human: 'Top →', group: 'Lift Both' },
      { move: Lp, human: 'Left ↑', group: 'Lift Both' },
      { move: U, human: 'Top ←', group: 'Drop Both' },
      { move: Rp, human: 'Right ↓', group: 'Drop Both' },
      { move: Up, human: 'Top →', group: 'Drop Both' },
      { move: L, human: 'Left ↓', group: 'Drop Both' },
    ],
  },
  {
    id: 'finish-corners',
    stage: 7,
    title: '7. Twist Final Corners',
    shortTitle: 'Finish',
    diagram: 'finish-corners',
    focusMask: 'all',
    oneLiner:
      'Twist the last corners upright to solve the entire cube!',
    keyInsight:
      'Just repeat 4 simple beats: Down, Left, Up, Right (R′ D′ R D) twice until the corner clicks into place:',
    steps: [
      { move: Rp, human: 'Right ↓', group: 'Round 1' },
      { move: Dp, human: 'Bottom ←', group: 'Round 1' },
      { move: R, human: 'Right ↑', group: 'Round 1' },
      { move: D, human: 'Bottom →', group: 'Round 1' },
      { move: Rp, human: 'Right ↓', group: 'Round 2' },
      { move: Dp, human: 'Bottom ←', group: 'Round 2' },
      { move: R, human: 'Right ↑', group: 'Round 2' },
      { move: D, human: 'Bottom →', group: 'Round 2' },
    ],
  },
];

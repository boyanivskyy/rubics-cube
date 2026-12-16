# Rubics Cube — Precision 3D Mechanical Atelier

An interactive 3D Rubik's Cube studio built with **Three.js**, **React 19**, and **TypeScript**. Experiment with arbitrary `N×N×N` cubes, watch an animated step-by-step solver, or learn to solve a `3×3×3` cube from scratch with built-in interactive lessons.

## Features

- **Arbitrary `N×N×N` 3D Cube Engine**
  - Switch between classic presets (`2×2`, `3×3`, `4×4`, `5×5`) or enter custom cube sizes.
  - Custom Three.js WebGL studio lighting and environment reflections with smooth layer animations.
- **Interactive Solver & Playback Controls**
  - Scramble any cube and watch the optimized move sequence solve it step by step.
  - Play, pause, step forward, undo/redo move history, and adjust animation speed (`0.5×`, `1×`, `2×`, `4×`, `Turbo`).
- **Guided Beginner Lessons (`3×3×3`)**
  - Eight progressive stages: *How a Cube Works*, *White Cross*, *White Corners*, *Middle Edges*, *Yellow Cross*, *Align Edges*, *Position Corners*, and *Finish Corners*.
  - Includes 3D move hints, piece focus masks (dimming irrelevant pieces), auto-rotating camera guidance, SVG move diagrams, and streak feedback.
- **Atelier Polish**
  - Built-in solve timer, move notation history, **Obsidian** (dark) and **Studio** (light) themes, and synthesized Web Audio mechanical turn sounds.

## Tech Stack

- **Three.js** (`0.172`) — 3D geometry, studio environment lighting, and raycasted face interaction
- **React 19** + **TypeScript 5.7**
- **Vite 6** — fast dev server and production bundling
- **Lucide React** — crisp UI iconography

## Getting Started

```bash
# Install dependencies
npm install

# Start the development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## Project Structure

```text
src/
├── App.tsx                   # Studio HUD, timer, solver controls & lesson UI
├── components/
│   └── LessonDiagram.tsx     # SVG diagrams for each beginner solving stage
└── cube/
    ├── RubiksCubeEngine.ts   # Three.js N×N×N cube renderer, physics & animation loop
    ├── lessons.ts            # 8-stage beginner layer-by-layer curriculum
    ├── moveOptimizer.ts      # Move sequence simplification & cancellation
    ├── soundEngine.ts        # Synthesized Web Audio mechanical click sounds
    └── types.ts              # Cube move notation, snapshots & tutorial state types
```

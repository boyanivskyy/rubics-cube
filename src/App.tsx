import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  HelpCircle,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Shuffle,
  SkipForward,
  Sparkles,
  Square,
  Sun,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { RubiksCubeEngine } from './cube/RubiksCubeEngine';
import { CubeSnapshot, StudioTheme, moveToNotation } from './cube/types';
import { soundEngine } from './cube/soundEngine';

const PRESET_SIZES = [2, 3, 4, 5];
const SPEED_OPTIONS = [
  { label: '0.5×', value: 0.5 },
  { label: '1×', value: 1 },
  { label: '2×', value: 2 },
  { label: '4×', value: 4 },
  { label: 'Turbo', value: 7 },
];

const INITIAL_SNAPSHOT: CubeSnapshot = {
  size: 3,
  isSolved: true,
  isScrambled: false,
  isAnimating: false,
  isScrambling: false,
  moveCount: 0,
  canUndo: false,
  canRedo: false,
  historyLength: 0,
  solver: {
    active: false,
    paused: false,
    totalSteps: 0,
    currentStep: 0,
    moves: [],
  },
  lastMoveNotation: null,
  recentNotations: [],
  solvedTrigger: 0,
};

function formatTime(ms: number): string {
  const totalTenths = Math.floor(ms / 100);
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${mm}:${ss}.${tenths}`;
}

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RubiksCubeEngine | null>(null);

  const [snapshot, setSnapshot] = useState<CubeSnapshot>(INITIAL_SNAPSHOT);
  const [sizeInput, setSizeInput] = useState<string>('3');
  const [theme, setTheme] = useState<StudioTheme>('obsidian');
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [showSolvedBanner, setShowSolvedBanner] = useState<boolean>(false);

  // Session Timer
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const timerRunningRef = useRef<boolean>(false);
  const timerStartRef = useRef<number>(0);
  const lastSolvedTriggerRef = useRef<number>(0);

  // Initialize Three.js Engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RubiksCubeEngine(container, 3, 'obsidian', (next) => {
      setSnapshot(next);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync theme with 3D studio lighting
  useEffect(() => {
    engineRef.current?.setTheme(theme);
  }, [theme]);

  // Sync audio setting
  useEffect(() => {
    soundEngine.setEnabled(soundOn);
  }, [soundOn]);

  // Sync solver speed
  useEffect(() => {
    engineRef.current?.setSpeedMultiplier(speed);
  }, [speed]);

  // Manage timer & solved celebration banner
  useEffect(() => {
    // Reset timer when scrambling or freshly reset
    if (snapshot.isScrambling) {
      timerRunningRef.current = false;
      setElapsedMs(0);
      setShowSolvedBanner(false);
      return;
    }

    // Start timer on first manual move after scramble
    if (
      snapshot.isScrambled &&
      snapshot.moveCount > 0 &&
      !snapshot.solver.active &&
      !timerRunningRef.current
    ) {
      timerRunningRef.current = true;
      timerStartRef.current = performance.now() - elapsedMs;
    }

    // Stop timer & show celebration when solved
    if (snapshot.solvedTrigger > lastSolvedTriggerRef.current) {
      lastSolvedTriggerRef.current = snapshot.solvedTrigger;
      timerRunningRef.current = false;
      setShowSolvedBanner(true);
    }

    // Reset timer if user resets cube back to clean solved state
    if (snapshot.isSolved && !snapshot.isScrambled && snapshot.moveCount === 0 && snapshot.solvedTrigger === lastSolvedTriggerRef.current) {
      timerRunningRef.current = false;
    }
  }, [snapshot, elapsedMs]);

  // Smooth 10Hz timer tick when active
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (timerRunningRef.current) {
        setElapsedMs(performance.now() - timerStartRef.current);
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          engineRef.current?.redo();
        } else {
          engineRef.current?.undo();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (['r', 'l', 'u', 'd', 'f', 'b'].includes(key)) {
        e.preventDefault();
        engineRef.current?.performKeyboardMove(key, e.shiftKey);
      } else if (key === ' ') {
        e.preventDefault();
        if (snapshot.solver.active) {
          engineRef.current?.togglePauseSolve();
        } else if (!snapshot.isSolved) {
          engineRef.current?.startAutoSolve();
        }
      } else if (key === 's') {
        e.preventDefault();
        setShowSolvedBanner(false);
        engineRef.current?.scramble();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [snapshot.solver.active, snapshot.isSolved]);

  const applyCubeSize = (newSize: number) => {
    const clamped = Math.max(2, Math.min(12, Math.round(newSize)));
    setSizeInput(String(clamped));
    if (clamped !== snapshot.size) {
      timerRunningRef.current = false;
      setElapsedMs(0);
      setShowSolvedBanner(false);
      engineRef.current?.buildCube(clamped);
    }
  };

  const handleSizeInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^0-9]/g, '');
    setSizeInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= 2 && parsed <= 12) {
      applyCubeSize(parsed);
    }
  };

  const handleSizeInputBlur = () => {
    const parsed = parseInt(sizeInput, 10);
    if (Number.isNaN(parsed)) {
      setSizeInput(String(snapshot.size));
    } else {
      applyCubeSize(parsed);
    }
  };

  const handleScramble = () => {
    setShowSolvedBanner(false);
    timerRunningRef.current = false;
    setElapsedMs(0);
    engineRef.current?.scramble();
  };

  const handleReset = () => {
    setShowSolvedBanner(false);
    timerRunningRef.current = false;
    setElapsedMs(0);
    engineRef.current?.resetCube();
  };

  const solverProgressPct =
    snapshot.solver.totalSteps > 0
      ? Math.min(
          100,
          (snapshot.solver.currentStep / snapshot.solver.totalSteps) * 100
        )
      : 0;

  const currentSolverNotation =
    snapshot.solver.active &&
    snapshot.solver.currentStep < snapshot.solver.moves.length
      ? moveToNotation(
          snapshot.solver.moves[snapshot.solver.currentStep],
          snapshot.size
        )
      : null;

  return (
    <div className="studio-shell" data-theme={theme}>
      <div className="studio-grain" aria-hidden="true" />

      {/* Full-bleed interactive 3D WebGL Canvas */}
      <div ref={mountRef} className="canvas-viewport" />

      <div className="studio-vignette" aria-hidden="true" />

      {/* Minimalist Floating Studio HUD */}
      <div className="hud-layer">
        {/* Top Row */}
        <header className="hud-top">
          <div className="brand-badge">
            <div className="brand-emblem" aria-hidden="true">
              <span style={{ background: '#b91c2e' }} />
              <span style={{ background: '#dca322' }} />
              <span style={{ background: '#1a4fa8' }} />
              <span style={{ background: '#15804d' }} />
            </div>
            <div className="brand-text">
              <span className="brand-title">Rubics Cude</span>
              <span className="brand-sub">
                <span
                  className={`status-dot ${snapshot.isSolved ? '' : 'scrambled'}`}
                />
                {snapshot.size}×{snapshot.size}×{snapshot.size} ·{' '}
                {snapshot.isScrambling
                  ? 'Scrambling'
                  : snapshot.solver.active
                    ? 'Solving'
                    : snapshot.isSolved
                      ? 'Solved'
                      : 'In Play'}
              </span>
            </div>
          </div>

          <div className="hud-top-right">
            <div className="telemetry-pill" aria-label="Session telemetry">
              <div className="metric">
                <span className="metric-label">Time</span>
                <span className="metric-value">{formatTime(elapsedMs)}</span>
              </div>
              <div className="telemetry-divider" />
              <div className="metric">
                <span className="metric-label">Moves</span>
                <span className="metric-value">{snapshot.moveCount}</span>
              </div>
            </div>

            <div className="icon-group">
              <button
                type="button"
                className="icon-btn"
                onClick={() =>
                  setTheme((t) => (t === 'obsidian' ? 'alabaster' : 'obsidian'))
                }
                title={
                  theme === 'obsidian'
                    ? 'Switch to Alabaster Daylight'
                    : 'Switch to Obsidian Studio'
                }
                aria-label="Toggle studio lighting"
              >
                {theme === 'obsidian' ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSoundOn((s) => !s)}
                title={soundOn ? 'Mute sound effects' : 'Enable sound effects'}
                aria-label="Toggle sound"
              >
                {soundOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => engineRef.current?.resetCamera()}
                title="Reset camera angle"
                aria-label="Reset camera"
              >
                <Camera size={17} />
              </button>
              <button
                type="button"
                className={`icon-btn ${showHelp ? 'active' : ''}`}
                onClick={() => setShowHelp((h) => !h)}
                title="Controls & keyboard shortcuts"
                aria-label="Controls guide"
              >
                <HelpCircle size={17} />
              </button>
            </div>
          </div>
        </header>

        {/* Solved Celebration Banner */}
        {showSolvedBanner && (
          <div className="solved-banner" role="status">
            <span className="solved-title">
              <CheckCircle2 size={17} />
              Cube Solved
            </span>
            <span className="solved-stats">
              {snapshot.size}×{snapshot.size} ·{' '}
              {elapsedMs > 0 ? formatTime(elapsedMs) : 'Auto-Solved'}
              {snapshot.moveCount > 0 ? ` · ${snapshot.moveCount} moves` : ''}
            </span>
            <button
              type="button"
              className="solved-cta"
              onClick={handleScramble}
            >
              Scramble Again
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => setShowSolvedBanner(false)}
              aria-label="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Controls Guide Popover */}
        {showHelp && (
          <aside className="help-popover" aria-label="Controls guide">
            <div className="help-title">
              <span>Controls & Shortcuts</span>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                onClick={() => setShowHelp(false)}
                aria-label="Close help"
              >
                <X size={14} />
              </button>
            </div>
            <div className="help-list">
              <div className="help-row">
                <span>Turn any slice</span>
                <span className="kbd">Drag Face</span>
              </div>
              <div className="help-row">
                <span>Orbit camera</span>
                <span className="kbd">Drag Space</span>
              </div>
              <div className="help-row">
                <span>Zoom in / out</span>
                <span className="kbd">Scroll / Pinch</span>
              </div>
              <div className="help-row">
                <span>Outer face turns</span>
                <span className="kbd">R L U D F B</span>
              </div>
              <div className="help-row">
                <span>Counter-clockwise</span>
                <span className="kbd">Shift + Key</span>
              </div>
              <div className="help-row">
                <span>Scramble cube</span>
                <span className="kbd">S</span>
              </div>
              <div className="help-row">
                <span>Auto-solve / Pause</span>
                <span className="kbd">Space</span>
              </div>
              <div className="help-row">
                <span>Undo / Redo</span>
                <span className="kbd">⌘Z / ⇧⌘Z</span>
              </div>
            </div>
          </aside>
        )}

        {/* Bottom Area */}
        <footer className="hud-bottom">
          {/* Live Move Notation Tape */}
          {snapshot.recentNotations.length > 0 && !snapshot.solver.active && (
            <div className="notation-tape" aria-label="Recent moves">
              {snapshot.recentNotations.slice(-10).map((note, idx, arr) => (
                <span
                  key={`${idx}-${note}`}
                  className={`notation-chip ${
                    idx === arr.length - 1 ? 'latest' : ''
                  }`}
                >
                  {note}
                </span>
              ))}
            </div>
          )}

          {/* Auto-Solver Playback Bar */}
          {snapshot.solver.active && (
            <div className="solver-bar">
              <div className="solver-progress-wrap">
                <div className="solver-meta">
                  <span>
                    Step {Math.min(snapshot.solver.currentStep + 1, snapshot.solver.totalSteps)} /{' '}
                    {snapshot.solver.totalSteps}
                  </span>
                  {currentSolverNotation && (
                    <strong style={{ color: 'var(--gold-soft)' }}>
                      {currentSolverNotation}
                    </strong>
                  )}
                </div>
                <div className="solver-track">
                  <div
                    className="solver-fill"
                    style={{ width: `${solverProgressPct}%` }}
                  />
                </div>
              </div>

              <div className="dock-section">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => engineRef.current?.togglePauseSolve()}
                  title={snapshot.solver.paused ? 'Resume solve' : 'Pause solve'}
                  aria-label={snapshot.solver.paused ? 'Resume' : 'Pause'}
                >
                  {snapshot.solver.paused ? <Play size={16} /> : <Pause size={16} />}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => engineRef.current?.stepSolve()}
                  title="Step one move"
                  aria-label="Step forward"
                >
                  <SkipForward size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => engineRef.current?.stopSolver()}
                  title="Stop auto-solve"
                  aria-label="Stop"
                >
                  <Square size={14} />
                </button>
              </div>

              <div className="speed-pills" aria-label="Animation speed">
                {SPEED_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`speed-pill ${speed === opt.value ? 'active' : ''}`}
                    onClick={() => setSpeed(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Main Floating Control Dock (Left rail on desktop, bottom dock on mobile) */}
          <div className="control-dock">
            {/* Cube Size Controls (Presets + Manual Custom N) */}
            <div className="dock-section" aria-label="Cube size">
              <span className="dock-section-label">Dimensions</span>
              <div className="size-presets">
                {PRESET_SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`size-btn ${snapshot.size === n ? 'active' : ''}`}
                    onClick={() => applyCubeSize(n)}
                  >
                    {n}×{n}
                  </button>
                ))}
              </div>

              <div
                className="custom-size-control"
                title="Specify custom cube size (2 to 12)"
              >
                <button
                  type="button"
                  className="stepper-btn"
                  onClick={() => applyCubeSize(snapshot.size - 1)}
                  disabled={snapshot.size <= 2}
                  aria-label="Decrease cube size"
                >
                  <Minus size={14} />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  className="custom-size-input"
                  value={sizeInput}
                  onChange={handleSizeInputChange}
                  onBlur={handleSizeInputBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="Custom cube size"
                />
                <span className="custom-size-unit">³</span>
                <button
                  type="button"
                  className="stepper-btn"
                  onClick={() => applyCubeSize(snapshot.size + 1)}
                  disabled={snapshot.size >= 12}
                  aria-label="Increase cube size"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div className="dock-divider" />

            {/* Core Puzzle Actions */}
            <div className="dock-section">
              <span className="dock-section-label">Actions</span>
              <button
                type="button"
                className="action-btn"
                onClick={handleScramble}
                disabled={snapshot.isScrambling}
              >
                <Shuffle size={15} />
                <span>Scramble</span>
              </button>

              <button
                type="button"
                className="action-btn primary"
                onClick={() =>
                  snapshot.solver.active
                    ? engineRef.current?.togglePauseSolve()
                    : engineRef.current?.startAutoSolve()
                }
                disabled={
                  snapshot.isScrambling ||
                  (snapshot.isSolved && !snapshot.solver.active)
                }
              >
                {snapshot.solver.active ? (
                  snapshot.solver.paused ? (
                    <>
                      <Play size={15} />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause size={15} />
                      <span>Solving…</span>
                    </>
                  )
                ) : (
                  <>
                    <Sparkles size={15} />
                    <span>Auto-Solve</span>
                  </>
                )}
              </button>
            </div>

            <div className="dock-divider" />

            {/* Undo / Redo / Reset */}
            <div className="dock-section dock-history">
              <button
                type="button"
                className="icon-btn"
                onClick={() => engineRef.current?.undo()}
                disabled={!snapshot.canUndo}
                title="Undo move (⌘Z)"
                aria-label="Undo"
              >
                <Undo2 size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => engineRef.current?.redo()}
                disabled={!snapshot.canRedo}
                title="Redo move (⇧⌘Z)"
                aria-label="Redo"
              >
                <Redo2 size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={handleReset}
                disabled={snapshot.isScrambling || (snapshot.isSolved && snapshot.moveCount === 0)}
                title="Reset cube"
                aria-label="Reset cube"
              >
                <RotateCcw size={16} />
              </button>
            </div>
          </div>

          <p className="gesture-hint">
            Drag any face to turn slices · Drag background to orbit · Set any size up to 12³
          </p>
        </footer>
      </div>
    </div>
  );
}

export default App;

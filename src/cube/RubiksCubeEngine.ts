import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  Axis,
  CubeMove,
  CubeSnapshot,
  StudioTheme,
  TutorialTab,
  explainMove,
  moveToNotation,
} from './types';
import { BEGINNER_LESSONS, LessonFocusMask } from './lessons';
import {
  computeSolveSequence,
  generateScramble,
  invertMove,
} from './moveOptimizer';
import { soundEngine } from './soundEngine';

interface StickerMeta {
  colorId: number;
  localNormal: THREE.Vector3;
  mesh: THREE.Mesh;
}

interface CubieRecord {
  group: THREE.Group;
  gx: number;
  gy: number;
  gz: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  stickers: StickerMeta[];
}

interface QueuedAnimation {
  move: CubeMove;
  durationMs: number;
  recordInHistory: boolean;
  source:
    | 'manual'
    | 'scramble'
    | 'solve'
    | 'undo'
    | 'redo'
    | 'tutorial_demo'
    | 'lesson_demo';
  easing: 'quartInOut' | 'quartOut';
}

interface ActiveAnimation {
  axis: Axis;
  layer: number;
  startAngle: number;
  targetAngle: number;
  elapsed: number;
  durationMs: number;
  cubies: CubieRecord[];
  turns: 1 | -1 | 2 | 0;
  recordInHistory: boolean;
  source:
    | 'manual'
    | 'scramble'
    | 'solve'
    | 'undo'
    | 'redo'
    | 'snap'
    | 'tutorial_demo'
    | 'lesson_demo';
  easing: 'quartInOut' | 'quartOut';
}

interface DragState {
  pointerId: number;
  cubie: CubieRecord;
  faceNormal: THREE.Vector3;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastTime: number;
  velocityPxPerSec: number;
  t1: THREE.Vector3;
  t2: THREE.Vector3;
  s1: THREE.Vector2;
  s2: THREE.Vector2;
  locked: boolean;
  chosenAxis: Axis | null;
  chosenLayer: number;
  chosenScreenDir: THREE.Vector2 | null;
  rotSign: 1 | -1;
  targetAngle: number;
  displayedAngle: number;
  cubies: CubieRecord[];
}

interface ParticleState {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  duration: number;
}

// Deep, jewel-toned architectural enamel palette
const FACE_COLORS = [
  0xb91c2e, // 0: +X Right  — Crimson Ruby
  0xd95c1c, // 1: -X Left   — Burnt Copper
  0xedeae2, // 2: +Y Up     — Warm Porcelain Ivory
  0xdca322, // 3: -Y Down   — Brushed Ochre Gold
  0x15804d, // 4: +Z Front  — Deep Forest Jade
  0x1a4fa8, // 5: -Z Back   — Royal Sapphire
];

const TOTAL_CUBE_EXTENT = 3.12;

// Weighted magnetic drag tuning constants
const DRAG_LOCK_THRESHOLD_PX = 16;
const PIXELS_PER_QUARTER_TURN = 198;
const COMMIT_RATIO_THRESHOLD = 0.37; // ~33 deg required for slow drag
const FLICK_MIN_ANGLE_RAD = 0.42; // ~24 deg + deliberate flick
const FLICK_VELOCITY_THRESHOLD = 580; // px/sec

function createRoundedSquareShape(size: number, radius: number): THREE.Shape {
  const half = size / 2;
  const r = Math.min(radius, half * 0.44);
  const shape = new THREE.Shape();
  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half);
  shape.quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r);
  shape.quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half);
  shape.quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r);
  shape.quadraticCurveTo(-half, -half, -half + r, -half);
  return shape;
}

function snapVectorToCardinal(v: THREE.Vector3): THREE.Vector3 {
  const ax = Math.abs(v.x);
  const ay = Math.abs(v.y);
  const az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return new THREE.Vector3(Math.sign(v.x) || 1, 0, 0);
  if (ay >= ax && ay >= az) return new THREE.Vector3(0, Math.sign(v.y) || 1, 0);
  return new THREE.Vector3(0, 0, Math.sign(v.z) || 1);
}

function snapQuaternionOrthogonal(q: THREE.Quaternion): void {
  const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const e = m.elements;
  const c0 = snapVectorToCardinal(new THREE.Vector3(e[0], e[1], e[2]));
  const c1 = snapVectorToCardinal(new THREE.Vector3(e[4], e[5], e[6]));
  const c2 = new THREE.Vector3().crossVectors(c0, c1).normalize();
  const snapped = new THREE.Matrix4().makeBasis(c0, c1, c2);
  q.setFromRotationMatrix(snapped);
}

function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

/**
 * Applies a subtle magnetic detent resistance near 0 rad so the first few
 * degrees feel held by magnets before gliding smoothly.
 */
function applyMagneticResistance(rawAngle: number): number {
  const sign = Math.sign(rawAngle);
  const mag = Math.abs(rawAngle);
  const detentZone = 0.22; // ~12.6 deg
  if (mag < detentZone) {
    // Soft resistance inside the magnetic hold zone
    const u = mag / detentZone;
    return sign * detentZone * (0.48 * u + 0.52 * u * u);
  }
  return sign * (detentZone + (mag - detentZone) * 0.96);
}

/**
 * Builds a high-contrast virtual product-photography studio environment
 * with luminous softbox strips and dark architectural walls for rich,
 * luxury reflections across beveled edges.
 */
function createLuxuryStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  theme: StudioTheme
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  // Balanced mid-dark neutral studio backdrop on light theme so enamel colors
  // stay vivid & luminous without milky washout or overly dark shadows.
  envScene.background = new THREE.Color(
    theme === 'obsidian' ? 0x090a0e : 0x484c56
  );

  const addSoftbox = (
    color: number,
    intensity: number,
    size: [number, number],
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  if (theme === 'obsidian') {
    // Overhead warm key softbox
    addSoftbox(0xfff5e6, 2.6, [9, 4.5], [1, 9, 2]);
    // Left tall cool-silver rim strip
    addSoftbox(0xdbe8ff, 2.0, [2.8, 10], [-10, 2, 4]);
    // Right warm champagne accent strip
    addSoftbox(0xffe4b8, 1.75, [3.0, 8.5], [10, 1.5, -3]);
    // Rear subtle crown rim
    addSoftbox(0xe2e8f0, 1.35, [7.5, 2.2], [0, 6, -10]);
    // Subtle warm floor bounce
    addSoftbox(0x3a3228, 0.65, [12, 12], [0, -8, 0]);
  } else {
    // Balanced gallery studio lighting: crisp overhead & side softboxes with warm bounce
    addSoftbox(0xfffcf7, 2.2, [9, 4.5], [2, 9.5, 3]);
    addSoftbox(0xf4f8ff, 1.5, [3.0, 9.5], [-10, 2.5, 4]);
    addSoftbox(0xfff2dc, 1.4, [3.0, 9.0], [10, 2, -2]);
    addSoftbox(0xeef2f8, 1.15, [7.5, 2.6], [0, 6, -10]);
    addSoftbox(0x8c857a, 0.85, [12, 12], [0, -8, 0]);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });

  return rt;
}

/**
 * Generates a fine procedural micro-bead roughness map so the dark chassis
 * looks like precision bead-blasted anodized aluminum rather than toy plastic.
 */
function createMicroGrainTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 115 + Math.floor(Math.random() * 44);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.02,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.64)');
  grad.addColorStop(0.38, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(0.72, 'rgba(0, 0, 0, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class RubiksCubeEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envRT: THREE.WebGLRenderTarget;
  private currentTheme: StudioTheme;

  private cubeRoot: THREE.Group;
  private pivotGroup: THREE.Group;
  private coreMesh: THREE.Mesh;
  private ambientLight: THREE.AmbientLight;
  private shadowMesh: THREE.Mesh;
  private shadowMaterial: THREE.MeshBasicMaterial;
  private plinthRing: THREE.Mesh;
  private plinthRingMat: THREE.MeshBasicMaterial;

  private grainTex: THREE.CanvasTexture;
  private bodyMaterial: THREE.MeshPhysicalMaterial;
  private coreMaterial: THREE.MeshStandardMaterial;
  private stickerMaterials: THREE.MeshPhysicalMaterial[];
  private dimmedStickerMaterial: THREE.MeshPhysicalMaterial;
  private sharedBodyGeo: THREE.BufferGeometry | null = null;
  private sharedTileGeo: THREE.BufferGeometry | null = null;

  private cubies: CubieRecord[] = [];
  private interactableMeshes: THREE.Object3D[] = [];
  private size = 3;
  private step = TOTAL_CUBE_EXTENT / 3;
  private halfOffset = 1;

  private history: CubeMove[] = [];
  private redoStack: CubeMove[] = [];
  private recentNotations: string[] = [];
  private moveCount = 0;
  private isScrambled = false;
  private solvedTrigger = 0;

  private queue: QueuedAnimation[] = [];
  private activeAnim: ActiveAnimation | null = null;
  private isScrambling = false;

  // Solver state
  private solverMoves: CubeMove[] = [];
  private solverIndex = 0;
  private solverActive = false;
  private solverPaused = false;
  private speedMultiplier = 1;

  // Interactive Tutorial Mode state
  private tutorialActive = false;
  private tutorialTab: TutorialTab = 'lessons';
  private lessonIndex = 0;
  private lessonStepIndex = 0;
  private lessonCompleted = false;
  private lessonDemoRunning = false;
  private lessonDemoResetTimer: number | null = null;
  private lessonHalfTurnDone = false;
  private tutorialShow3DHints = true;
  private tutorialAutoRotate = true;
  private tutorialTargetMove: CubeMove | null = null;
  private tutorialTotalSteps = 0;
  private tutorialRemainingSteps = 0;
  private tutorialCompletedSteps = 0;
  private tutorialStreak = 0;
  private tutorialFeedback: 'idle' | 'correct' | 'wrong' | 'demo' = 'idle';

  // 3D Slice Guide & Directional Arrow Visuals
  private guideGroup: THREE.Group;
  private guideMaterials: THREE.MeshBasicMaterial[] = [];
  private guidePulsePhase = 0;
  private cameraTargetSpherical: THREE.Spherical | null = null;

  // Pointer & drag interaction
  private raycaster = new THREE.Raycaster();
  private dragState: DragState | null = null;
  private hoveredCubie: CubieRecord | null = null;
  private userOrbiting = false;

  // Celebration particles
  private particles: ParticleState | null = null;

  // Animation loop
  private rafId: number | null = null;
  private lastFrameTime = performance.now();
  private disposed = false;

  private onSnapshot: (snapshot: CubeSnapshot) => void;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialSize: number,
    initialTheme: StudioTheme,
    onSnapshot: (snapshot: CubeSnapshot) => void
  ) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.currentTheme = initialTheme;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Scene & Bespoke Luxury Studio Environment
    this.scene = new THREE.Scene();
    this.envRT = createLuxuryStudioEnvironment(this.renderer, initialTheme);
    this.scene.environment = this.envRT.texture;

    // Camera
    const aspect =
      container.clientWidth / Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 100);
    this.camera.position.set(7.0, 5.4, 7.8);

    // Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.minDistance = 6.0;
    this.controls.maxDistance = 17.5;
    this.controls.rotateSpeed = 0.72;
    this.controls.addEventListener('start', () => {
      this.userOrbiting = true;
    });
    this.controls.addEventListener('end', () => {
      this.userOrbiting = false;
    });

    // Sculpted 3-Point Studio Lighting
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.24);
    this.scene.add(this.ambientLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.5);
    keyLight.position.set(6, 10, 7);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc7dcff, 0.65);
    fillLight.position.set(-8, 3, -5);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffe0b2, 0.75);
    rimLight.position.set(-2, -5, 7);
    this.scene.add(rimLight);

    // Ground Contact Shadow & Architectural Hairline Plinth Ring
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    const shadowGeo = new THREE.PlaneGeometry(6.2, 6.2);
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMaterial);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = -2.68;
    this.scene.add(this.shadowMesh);

    this.plinthRingMat = new THREE.MeshBasicMaterial({
      color: 0xdca322,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringGeo = new THREE.RingGeometry(2.42, 2.445, 96);
    this.plinthRing = new THREE.Mesh(ringGeo, this.plinthRingMat);
    this.plinthRing.rotation.x = -Math.PI / 2;
    this.plinthRing.position.y = -2.675;
    this.scene.add(this.plinthRing);

    // Materials — bead-blasted dark titanium chassis + lacquered ceramic inlays
    this.grainTex = createMicroGrainTexture();

    this.bodyMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x111216,
      roughness: 0.44,
      roughnessMap: this.grainTex,
      metalness: 0.28,
      clearcoat: 0.14,
      clearcoatRoughness: 0.32,
      envMapIntensity: 1.15,
    });

    this.coreMaterial = new THREE.MeshStandardMaterial({
      color: 0x1b1d24,
      roughness: 0.35,
      metalness: 0.72,
    });

    this.stickerMaterials = FACE_COLORS.map(
      (hex) =>
        new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness: 0.15,
          metalness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.055,
          reflectivity: 0.92,
          envMapIntensity: 1.45,
        })
    );

    this.dimmedStickerMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x2f333d,
      roughness: 0.62,
      metalness: 0.08,
      clearcoat: 0.15,
      clearcoatRoughness: 0.45,
      envMapIntensity: 0.55,
    });

    // Cube hierarchy + internal machined core sphere
    this.cubeRoot = new THREE.Group();
    this.pivotGroup = new THREE.Group();
    this.cubeRoot.add(this.pivotGroup);

    const coreGeo = new THREE.SphereGeometry(TOTAL_CUBE_EXTENT * 0.36, 32, 32);
    this.coreMesh = new THREE.Mesh(coreGeo, this.coreMaterial);
    this.cubeRoot.add(this.coreMesh);

    this.scene.add(this.cubeRoot);

    // 3D Learning Guide overlay group
    this.guideGroup = new THREE.Group();
    this.scene.add(this.guideGroup);

    this.setTheme(initialTheme);
    this.buildCube(initialSize);

    // Bind pointer events
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);

    // Resize handling
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Start render loop
    this.lastFrameTime = performance.now();
    this.animate();
  }

  public setTheme(theme: StudioTheme): void {
    if (theme !== this.currentTheme) {
      this.currentTheme = theme;
      const nextEnv = createLuxuryStudioEnvironment(this.renderer, theme);
      this.scene.environment = nextEnv.texture;
      this.envRT.dispose();
      this.envRT = nextEnv;
    }

    if (theme === 'obsidian') {
      this.ambientLight.intensity = 0.24;
      this.shadowMaterial.opacity = 0.88;
      this.plinthRingMat.color.setHex(0xdca322);
      this.plinthRingMat.opacity = 0.13;
      this.bodyMaterial.color.setHex(0x101116);
      this.bodyMaterial.envMapIntensity = 1.15;
      this.stickerMaterials.forEach((m) => {
        m.envMapIntensity = 1.3;
        m.clearcoat = 0.95;
      });
      this.dimmedStickerMaterial.color.setHex(0x2a2e38);
      this.renderer.toneMappingExposure = 1.06;
    } else {
      this.ambientLight.intensity = 0.42;
      this.shadowMaterial.opacity = 0.34;
      this.plinthRingMat.color.setHex(0x171920);
      this.plinthRingMat.opacity = 0.11;
      this.bodyMaterial.color.setHex(0x16181f);
      this.bodyMaterial.envMapIntensity = 0.95;
      this.stickerMaterials.forEach((m) => {
        m.envMapIntensity = 0.9;
        m.clearcoat = 0.84;
      });
      this.dimmedStickerMaterial.color.setHex(0x474c57);
      this.renderer.toneMappingExposure = 1.04;
    }
  }

  public setSpeedMultiplier(multiplier: number): void {
    this.speedMultiplier = Math.max(0.25, Math.min(8, multiplier));
  }

  public resetCamera(): void {
    this.cameraTargetSpherical = null;
    this.camera.position.set(7.0, 5.4, 7.8);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  // --- Interactive Tutorial API ---

  public setTutorialActive(active: boolean): void {
    if (this.tutorialActive === active) return;
    this.clearLessonDemoTimer();
    this.tutorialActive = active;

    if (active) {
      this.stopSolver();
      this.tutorialCompletedSteps = 0;
      this.tutorialStreak = 0;
      this.tutorialFeedback = 'idle';

      // Default to 7-stage Method Lessons unless user is mid-solve on a non-3x3 cube
      if (this.size !== 3 && !this.isGeometricallySolved()) {
        this.tutorialTab = 'hints';
        this.refreshTutorialTarget(true, true);
      } else {
        this.tutorialTab = 'lessons';
        this.setupLessonDrill(this.lessonIndex);
        return;
      }
    } else {
      this.lessonDemoRunning = false;
      this.tutorialTargetMove = null;
      this.tutorialTotalSteps = 0;
      this.tutorialRemainingSteps = 0;
      this.tutorialFeedback = 'idle';
      this.cameraTargetSpherical = null;
      this.applyFocusMask('all');
      this.clearGuideVisual();
    }
    this.emitSnapshot();
  }

  public setTutorialTab(tab: TutorialTab): void {
    if (this.tutorialTab === tab) return;
    this.clearLessonDemoTimer();
    this.lessonDemoRunning = false;
    this.tutorialTab = tab;
    this.tutorialFeedback = 'idle';

    if (tab === 'lessons') {
      this.setupLessonDrill(this.lessonIndex);
      return;
    } else {
      this.lessonCompleted = false;
      this.lessonHalfTurnDone = false;
      this.applyFocusMask('all');
      this.refreshTutorialTarget(true, true);
    }
    this.emitSnapshot();
  }

  public selectTutorialLesson(index: number): void {
    const clamped = Math.max(0, Math.min(BEGINNER_LESSONS.length - 1, index));
    this.lessonIndex = clamped;
    this.tutorialTab = 'lessons';
    this.setupLessonDrill(clamped);
  }

  /**
   * Highlights only the cubies relevant to the current learning stage and softly
   * dims distracting pieces to matte slate so beginners immediately see the pattern!
   */
  private applyFocusMask(mask: LessonFocusMask): void {
    for (const c of this.cubies) {
      let highlighted = true;

      if (mask !== 'all' && this.size === 3) {
        const isCenter =
          (c.homeX === 1 ? 1 : 0) +
            (c.homeY === 1 ? 1 : 0) +
            (c.homeZ === 1 ? 1 : 0) ===
          2;

        if (isCenter) {
          highlighted = true;
        } else if (mask === 'white_cross') {
          highlighted = c.homeY === 2 && (c.homeX === 1 || c.homeZ === 1);
        } else if (mask === 'first_layer') {
          highlighted = c.homeY === 2;
        } else if (mask === 'first_two_layers') {
          highlighted = c.homeY >= 1;
        }
      }

      for (const s of c.stickers) {
        s.mesh.material = highlighted
          ? this.stickerMaterials[s.colorId]
          : this.dimmedStickerMaterial;
      }
    }
  }

  /**
   * Resets to a clean 3×3×3 cube and applies the exact inverse of the lesson's
   * algorithm so the user immediately practices that exact stage!
   */
  public setupLessonDrill(index = this.lessonIndex): void {
    this.clearLessonDemoTimer();
    this.lessonDemoRunning = false;
    this.lessonIndex = Math.max(0, Math.min(BEGINNER_LESSONS.length - 1, index));
    const lesson = BEGINNER_LESSONS[this.lessonIndex];
    const lessonMoves = lesson.steps.map((s) => s.move);

    // Ensure clean solved 3×3×3 cube
    this.buildCube(3);

    // Apply stage-specific 3D piece spotlighting
    this.applyFocusMask(lesson.focusMask);

    if (lessonMoves.length === 0) {
      // Stage 0: Interactive Basics Playground (starts clean & solved)
      this.isScrambled = false;
      this.lessonStepIndex = 0;
      this.lessonCompleted = false;
      this.tutorialTargetMove = null;
      this.resetCamera();
      this.emitSnapshot();
      return;
    }

    // Apply exact inverse of lesson moves instantaneously
    const setupMoves = [...lessonMoves].reverse().map(invertMove);
    for (const m of setupMoves) {
      this.applyMoveInstant(m);
      this.history.push(m);
    }

    this.isScrambled = true;
    this.moveCount = 0;
    this.lessonStepIndex = 0;
    this.lessonHalfTurnDone = false;
    this.lessonCompleted = false;
    this.tutorialFeedback = 'idle';
    this.tutorialTotalSteps = lessonMoves.length;
    this.tutorialRemainingSteps = lessonMoves.length;
    this.tutorialCompletedSteps = 0;
    this.tutorialTargetMove = lessonMoves[0] ?? null;

    this.rebuildGuideVisual();
    if (this.tutorialAutoRotate && this.tutorialTargetMove) {
      this.focusCameraOnGuide();
    }
    this.emitSnapshot();
  }

  /**
   * Plays the entire lesson algorithm slowly as a visual demo, then resets the drill
   * so the user can try it themselves right after watching!
   */
  public watchLessonDemo(): void {
    if (!this.tutorialActive || this.tutorialTab !== 'lessons') return;
    const lesson = BEGINNER_LESSONS[this.lessonIndex];
    const lessonMoves = lesson.steps.map((s) => s.move);
    if (lessonMoves.length === 0) return;

    this.setupLessonDrill(this.lessonIndex);

    this.lessonDemoRunning = true;
    this.tutorialFeedback = 'demo';
    this.rebuildGuideVisual();

    for (const move of lessonMoves) {
      this.queue.push({
        move,
        durationMs: move.turns === 2 ? 640 : 490,
        recordInHistory: true,
        source: 'lesson_demo',
        easing: 'quartInOut',
      });
    }
    this.emitSnapshot();
  }

  private clearLessonDemoTimer(): void {
    if (this.lessonDemoResetTimer !== null) {
      window.clearTimeout(this.lessonDemoResetTimer);
      this.lessonDemoResetTimer = null;
    }
  }

  /**
   * Applies a single CubeMove instantaneously (no animation) for crisp lesson drill setups.
   */
  private applyMoveInstant(move: CubeMove): void {
    const layerCubies = this.getLayerCubies(move.axis, move.layer);
    this.pivotGroup.position.set(0, 0, 0);
    this.pivotGroup.rotation.set(0, 0, 0);
    this.pivotGroup.updateMatrixWorld(true);

    for (const c of layerCubies) {
      this.pivotGroup.attach(c.group);
    }

    this.pivotGroup.rotation[move.axis] = move.turns * (Math.PI / 2);
    this.pivotGroup.updateMatrixWorld(true);

    for (const c of layerCubies) {
      this.cubeRoot.attach(c.group);
      const gx = Math.round(c.group.position.x / this.step + this.halfOffset);
      const gy = Math.round(c.group.position.y / this.step + this.halfOffset);
      const gz = Math.round(c.group.position.z / this.step + this.halfOffset);
      c.gx = Math.max(0, Math.min(this.size - 1, gx));
      c.gy = Math.max(0, Math.min(this.size - 1, gy));
      c.gz = Math.max(0, Math.min(this.size - 1, gz));
      c.group.position.set(
        (c.gx - this.halfOffset) * this.step,
        (c.gy - this.halfOffset) * this.step,
        (c.gz - this.halfOffset) * this.step
      );
      snapQuaternionOrthogonal(c.group.quaternion);
    }
    this.pivotGroup.rotation.set(0, 0, 0);
  }

  public setTutorialShow3DHints(show: boolean): void {
    this.tutorialShow3DHints = show;
    this.rebuildGuideVisual();
    this.emitSnapshot();
  }

  public setTutorialAutoRotate(enabled: boolean): void {
    this.tutorialAutoRotate = enabled;
    if (enabled && this.tutorialActive && this.tutorialTargetMove) {
      this.focusCameraOnGuide();
    } else if (!enabled) {
      this.cameraTargetSpherical = null;
    }
    this.emitSnapshot();
  }

  /**
   * Optional helper: smoothly demonstrates the current target move once if the user asks.
   */
  public performTutorialDemoStep(): void {
    if (
      !this.tutorialActive ||
      !this.tutorialTargetMove ||
      this.isScrambling ||
      this.activeAnim ||
      this.queue.length > 0
    ) {
      return;
    }
    this.tutorialFeedback = 'demo';
    this.focusCameraOnGuide();
    this.redoStack = [];
    this.queue.push({
      move: this.tutorialTargetMove,
      durationMs: this.tutorialTargetMove.turns === 2 ? 540 : 420,
      recordInHistory: true,
      source: 'tutorial_demo',
      easing: 'quartInOut',
    });
    this.emitSnapshot();
  }

  /**
   * Smoothly orbits the camera on a spherical arc to a clear, expressive 3/4 view
   * directly facing the highlighted slice so the turn and arrows are unmistakably visible.
   */
  public focusCameraOnGuide(): void {
    const move = this.tutorialTargetMove;
    if (!move) {
      this.resetCamera();
      return;
    }
    const dist = Math.max(10.5, Math.min(13.2, this.camera.position.length() || 11.8));
    const mid = (this.size - 1) / 2;
    const isPositiveSide = move.layer >= mid;
    const isMiddle = this.size % 2 === 1 && move.layer === Math.floor(this.size / 2);

    const dir = new THREE.Vector3();
    if (move.axis === 'x') {
      // Looking clearly at Right (+X) or Left (-X) face from an elevated 3/4 angle
      const xSign = isMiddle ? 1 : isPositiveSide ? 1 : -1;
      dir.set(xSign * 1.28, 0.72, 0.92);
    } else if (move.axis === 'y') {
      // Looking clearly at Top (+Y) or Bottom (-Y) face so horizontal spin is crystal clear
      const ySign = isMiddle ? 1 : isPositiveSide ? 1 : -1;
      dir.set(0.86, ySign * 1.32, 0.92);
    } else {
      // Looking clearly at Front (+Z) or Back (-Z) face
      const zSign = isMiddle ? 1 : isPositiveSide ? 1 : -1;
      dir.set(0.88, 0.74, zSign * 1.28);
    }

    dir.normalize().multiplyScalar(dist);
    this.cameraTargetSpherical = new THREE.Spherical().setFromVector3(dir);
  }

  private refreshTutorialTarget(resetTotal = false, shouldFocus = false): void {
    if (!this.tutorialActive) {
      this.tutorialTargetMove = null;
      this.clearGuideVisual();
      return;
    }

    if (this.isGeometricallySolved() || this.isScrambling) {
      this.tutorialTargetMove = null;
      this.tutorialRemainingSteps = 0;
      this.clearGuideVisual();
      return;
    }

    const seq = computeSolveSequence(this.history);
    this.tutorialRemainingSteps = seq.length;
    if (
      resetTotal ||
      this.tutorialTotalSteps === 0 ||
      seq.length > this.tutorialTotalSteps
    ) {
      this.tutorialTotalSteps = Math.max(
        seq.length + this.tutorialCompletedSteps,
        seq.length
      );
    }
    this.tutorialTargetMove = seq.length > 0 ? seq[0] : null;
    this.rebuildGuideVisual();

    if (shouldFocus && this.tutorialAutoRotate && this.tutorialTargetMove) {
      this.focusCameraOnGuide();
    }
  }

  private clearGuideVisual(): void {
    while (this.guideGroup.children.length > 0) {
      const child = this.guideGroup.children[0];
      this.guideGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    }
    this.guideMaterials = [];
  }

  /**
   * Builds a 3D glowing slice halo frame + two opposite curved directional arc arrows
   * right around the target slice when 3D hints are enabled.
   */
  private rebuildGuideVisual(): void {
    this.clearGuideVisual();
    if (
      !this.tutorialActive ||
      !this.tutorialShow3DHints ||
      !this.tutorialTargetMove ||
      this.isScrambling
    ) {
      return;
    }

    const move = this.tutorialTargetMove;
    const guideColor =
      this.tutorialFeedback === 'wrong'
        ? 0xf59e0b // Warm amber for corrective turn
        : 0xe6bd5c; // Champagne gold for active tutorial hint

    const layerCoord = (move.layer - this.halfOffset) * this.step;
    const sliceThickness = this.step * 0.94;
    const outerHalf = TOTAL_CUBE_EXTENT * 0.5 + 0.085;

    const holder = new THREE.Group();
    if (move.axis === 'x') {
      holder.rotation.y = Math.PI / 2;
      holder.position.x = layerCoord;
    } else if (move.axis === 'y') {
      holder.rotation.x = -Math.PI / 2;
      holder.position.y = layerCoord;
    } else {
      holder.position.z = layerCoord;
    }

    // 1. Subtle glowing perimeter band hugging the target slice
    const haloMat = new THREE.MeshBasicMaterial({
      color: guideColor,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.guideMaterials.push(haloMat);

    const bandThickness = 0.036;
    const edgeLen = outerHalf * 2 + bandThickness;
    const makeBar = (w: number, h: number, x: number, y: number) => {
      const geo = new THREE.BoxGeometry(w, h, sliceThickness * 0.9);
      const mesh = new THREE.Mesh(geo, haloMat);
      mesh.position.set(x, y, 0);
      holder.add(mesh);
    };
    makeBar(edgeLen, bandThickness, 0, outerHalf);
    makeBar(edgeLen, bandThickness, 0, -outerHalf);
    makeBar(bandThickness, edgeLen, outerHalf, 0);
    makeBar(bandThickness, edgeLen, -outerHalf, 0);

    // 2. Two opposite curved 3D directional arc arrows orbiting the slice
    const arrowMat = new THREE.MeshBasicMaterial({
      color: guideColor,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.guideMaterials.push(arrowMat);

    const arcRadius = TOTAL_CUBE_EXTENT * 0.66;
    const dirSign = move.turns === -1 ? -1 : 1;
    const arcSpan = move.turns === 2 ? 0.98 : 0.78;

    const buildArcArrow = (startAngle: number) => {
      const pts: THREE.Vector3[] = [];
      const segments = 24;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const a = startAngle + dirSign * arcSpan * t;
        pts.push(
          new THREE.Vector3(Math.cos(a) * arcRadius, Math.sin(a) * arcRadius, 0)
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.04, 10, false);
      const tubeMesh = new THREE.Mesh(tubeGeo, arrowMat);
      holder.add(tubeMesh);

      const addHead = (tipFraction: number) => {
        const endAngle = startAngle + dirSign * arcSpan * tipFraction;
        const pos = new THREE.Vector3(
          Math.cos(endAngle) * arcRadius,
          Math.sin(endAngle) * arcRadius,
          0
        );
        const tangent = new THREE.Vector3(
          -Math.sin(endAngle) * dirSign,
          Math.cos(endAngle) * dirSign,
          0
        ).normalize();

        const coneGeo = new THREE.ConeGeometry(0.11, 0.27, 14);
        const cone = new THREE.Mesh(coneGeo, arrowMat);
        cone.position.copy(pos);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
        holder.add(cone);
      };

      addHead(1.0);
      if (move.turns === 2) {
        addHead(0.74);
      }
    };

    buildArcArrow(Math.PI * 0.2);
    buildArcArrow(Math.PI * 1.2);

    this.guideGroup.add(holder);
  }

  public buildCube(newSize: number): void {
    const clamped = Math.max(2, Math.min(12, Math.round(newSize)));
    this.cancelOngoingActions();

    for (const c of this.cubies) {
      this.cubeRoot.remove(c.group);
    }
    this.cubies = [];
    this.interactableMeshes = [];

    this.sharedBodyGeo?.dispose();
    this.sharedTileGeo?.dispose();

    this.size = clamped;
    this.step = TOTAL_CUBE_EXTENT / this.size;
    this.halfOffset = (this.size - 1) / 2;

    // Tighter mechanical tolerance & richer rounded chamfer on cubie chassis
    const cubieSize = this.step * (this.size >= 8 ? 0.962 : 0.95);
    const bevelSegments = this.size >= 8 ? 2 : 4;
    const cornerRadius = cubieSize * 0.145;

    this.sharedBodyGeo = new RoundedBoxGeometry(
      cubieSize,
      cubieSize,
      cubieSize,
      bevelSegments,
      cornerRadius
    );

    // Real 3D beveled ceramic inlay tile geometry
    const tileOuter = cubieSize * 0.815;
    const tileBevel = cubieSize * 0.026;
    const tileCoreSize = tileOuter - tileBevel * 2;
    const tileCornerR = tileCoreSize * 0.17;
    const tileDepth = cubieSize * 0.018;

    this.sharedTileGeo = new THREE.ExtrudeGeometry(
      createRoundedSquareShape(tileCoreSize, tileCornerR),
      {
        depth: tileDepth,
        bevelEnabled: true,
        bevelThickness: tileBevel * 0.85,
        bevelSize: tileBevel,
        bevelSegments: this.size >= 8 ? 1 : 3,
        curveSegments: this.size >= 8 ? 3 : 6,
      }
    );
    // Center geometry in Z so it sits cleanly on the cubie face
    this.sharedTileGeo.computeVertexNormals();

    // Seat tile snugly on face so its beveled lip rises slightly above the chassis
    const faceOffset = cubieSize * 0.5 - tileDepth * 0.15;
    const maxIdx = this.size - 1;

    // Create ONLY surface cubies (hollow interior)
    for (let x = 0; x < this.size; x++) {
      for (let y = 0; y < this.size; y++) {
        for (let z = 0; z < this.size; z++) {
          const isSurface =
            x === 0 ||
            x === maxIdx ||
            y === 0 ||
            y === maxIdx ||
            z === 0 ||
            z === maxIdx;
          if (!isSurface) continue;

          const group = new THREE.Group();
          group.position.set(
            (x - this.halfOffset) * this.step,
            (y - this.halfOffset) * this.step,
            (z - this.halfOffset) * this.step
          );

          const bodyMesh = new THREE.Mesh(
            this.sharedBodyGeo,
            this.bodyMaterial
          );
          group.add(bodyMesh);

          const stickers: StickerMeta[] = [];
          const record: CubieRecord = {
            group,
            gx: x,
            gy: y,
            gz: z,
            homeX: x,
            homeY: y,
            homeZ: z,
            stickers,
          };
          bodyMesh.userData.cubie = record;
          this.interactableMeshes.push(bodyMesh);

          const addTile = (
            colorId: number,
            pos: [number, number, number],
            rot: [number, number, number],
            localNormal: THREE.Vector3
          ) => {
            const tile = new THREE.Mesh(
              this.sharedTileGeo!,
              this.stickerMaterials[colorId]
            );
            tile.position.set(pos[0], pos[1], pos[2]);
            tile.rotation.set(rot[0], rot[1], rot[2]);
            tile.userData.cubie = record;
            group.add(tile);
            this.interactableMeshes.push(tile);
            stickers.push({ colorId, localNormal, mesh: tile });
          };

          if (x === maxIdx) {
            addTile(
              0,
              [faceOffset, 0, 0],
              [0, Math.PI / 2, 0],
              new THREE.Vector3(1, 0, 0)
            );
          }
          if (x === 0) {
            addTile(
              1,
              [-faceOffset, 0, 0],
              [0, -Math.PI / 2, 0],
              new THREE.Vector3(-1, 0, 0)
            );
          }
          if (y === maxIdx) {
            addTile(
              2,
              [0, faceOffset, 0],
              [-Math.PI / 2, 0, 0],
              new THREE.Vector3(0, 1, 0)
            );
          }
          if (y === 0) {
            addTile(
              3,
              [0, -faceOffset, 0],
              [Math.PI / 2, 0, 0],
              new THREE.Vector3(0, -1, 0)
            );
          }
          if (z === maxIdx) {
            addTile(
              4,
              [0, 0, faceOffset],
              [0, 0, 0],
              new THREE.Vector3(0, 0, 1)
            );
          }
          if (z === 0) {
            addTile(
              5,
              [0, 0, -faceOffset],
              [0, Math.PI, 0],
              new THREE.Vector3(0, 0, -1)
            );
          }

          this.cubeRoot.add(group);
          this.cubies.push(record);
        }
      }
    }

    this.history = [];
    this.redoStack = [];
    this.recentNotations = [];
    this.moveCount = 0;
    this.isScrambled = false;
    this.tutorialCompletedSteps = 0;
    this.tutorialStreak = 0;
    this.tutorialTotalSteps = 0;
    this.tutorialFeedback = 'idle';
    this.tutorialTargetMove = null;
    this.lessonCompleted = false;
    this.lessonHalfTurnDone = false;
    this.cameraTargetSpherical = null;
    this.clearGuideVisual();
    this.emitSnapshot();
  }

  public scramble(): void {
    if (this.isScrambling) return;
    this.stopSolver();
    this.clearLessonDemoTimer();
    this.lessonDemoRunning = false;
    if (this.tutorialActive && this.tutorialTab === 'lessons') {
      // Scrambling switches to Hint My Cube mode if tutorial is open
      this.tutorialTab = 'hints';
      this.applyFocusMask('all');
    }
    this.queue = [];
    this.redoStack = [];
    this.tutorialCompletedSteps = 0;
    this.tutorialStreak = 0;
    this.tutorialTotalSteps = 0;
    this.tutorialFeedback = 'idle';
    this.tutorialTargetMove = null;
    this.lessonCompleted = false;
    this.lessonHalfTurnDone = false;
    this.cameraTargetSpherical = null;
    this.clearGuideVisual();

    const moves = generateScramble(this.size);
    this.isScrambling = true;
    this.isScrambled = true;
    this.moveCount = 0;

    // Fluid, rhythmic scramble pace
    const baseMs = this.size <= 3 ? 122 : this.size <= 5 ? 98 : 76;
    for (const move of moves) {
      this.queue.push({
        move,
        durationMs: move.turns === 2 ? baseMs * 1.28 : baseMs,
        recordInHistory: true,
        source: 'scramble',
        easing: 'quartInOut',
      });
    }
    this.emitSnapshot();
  }

  public startAutoSolve(): void {
    if (this.isScrambling || this.isGeometricallySolved()) return;
    if (this.dragState) return;

    if (this.tutorialActive) {
      this.tutorialActive = false;
      this.tutorialTargetMove = null;
      this.cameraTargetSpherical = null;
      this.clearGuideVisual();
    }

    this.queue = [];
    this.redoStack = [];
    const sequence = computeSolveSequence(this.history);
    if (sequence.length === 0) {
      this.emitSnapshot();
      return;
    }

    this.solverMoves = sequence;
    this.solverIndex = 0;
    this.solverActive = true;
    this.solverPaused = false;
    this.enqueueNextSolverMove();
    this.emitSnapshot();
  }

  public togglePauseSolve(): void {
    if (!this.solverActive) return;
    this.solverPaused = !this.solverPaused;
    if (!this.solverPaused && !this.activeAnim && this.queue.length === 0) {
      this.enqueueNextSolverMove();
    }
    this.emitSnapshot();
  }

  public stepSolve(): void {
    if (!this.solverActive) {
      if (this.isScrambling || this.isGeometricallySolved()) return;
      const sequence = computeSolveSequence(this.history);
      if (sequence.length === 0) return;
      this.solverMoves = sequence;
      this.solverIndex = 0;
      this.solverActive = true;
      this.solverPaused = true;
    }
    if (!this.solverPaused) {
      this.solverPaused = true;
    }
    if (!this.activeAnim && this.queue.length === 0) {
      this.enqueueNextSolverMove();
    }
    this.emitSnapshot();
  }

  public stopSolver(): void {
    if (!this.solverActive) return;
    this.solverActive = false;
    this.solverPaused = false;
    this.solverMoves = [];
    this.solverIndex = 0;
    this.queue = this.queue.filter((q) => q.source !== 'solve');
    this.emitSnapshot();
  }

  public undo(): void {
    if (this.isScrambling || this.history.length === 0) return;
    this.stopSolver();
    if (this.activeAnim || this.queue.length > 0) return;

    const last = this.history.pop()!;
    this.redoStack.push(last);
    const inv = invertMove(last);

    this.queue.push({
      move: inv,
      durationMs: 255,
      recordInHistory: false,
      source: 'undo',
      easing: 'quartOut',
    });
    this.emitSnapshot();
  }

  public redo(): void {
    if (this.isScrambling || this.redoStack.length === 0) return;
    this.stopSolver();
    if (this.activeAnim || this.queue.length > 0) return;

    const next = this.redoStack.pop()!;
    this.queue.push({
      move: next,
      durationMs: 255,
      recordInHistory: true,
      source: 'redo',
      easing: 'quartOut',
    });
    this.emitSnapshot();
  }

  public performKeyboardMove(key: string, shiftKey: boolean): void {
    if (this.isScrambling) return;
    const upper = key.toUpperCase();
    const maxIdx = this.size - 1;

    let axis: Axis | null = null;
    let layer = 0;
    let cwSign: 1 | -1 = -1;

    switch (upper) {
      case 'R':
        axis = 'x';
        layer = maxIdx;
        cwSign = -1;
        break;
      case 'L':
        axis = 'x';
        layer = 0;
        cwSign = 1;
        break;
      case 'U':
        axis = 'y';
        layer = maxIdx;
        cwSign = -1;
        break;
      case 'D':
        axis = 'y';
        layer = 0;
        cwSign = 1;
        break;
      case 'F':
        axis = 'z';
        layer = maxIdx;
        cwSign = -1;
        break;
      case 'B':
        axis = 'z';
        layer = 0;
        cwSign = 1;
        break;
      default:
        return;
    }

    this.stopSolver();
    this.redoStack = [];
    const turns: 1 | -1 = shiftKey ? (cwSign === 1 ? -1 : 1) : cwSign;
    this.queue.push({
      move: { axis, layer, turns },
      durationMs: 250,
      recordInHistory: true,
      source: 'manual',
      easing: 'quartInOut',
    });
    this.emitSnapshot();
  }

  public resetCube(): void {
    this.buildCube(this.size);
  }

  private cancelOngoingActions(): void {
    this.clearLessonDemoTimer();
    this.lessonDemoRunning = false;
    this.cameraTargetSpherical = null;
    this.queue = [];
    if (this.activeAnim) {
      this.finishActiveAnimation(true);
    }
    this.dragState = null;
    this.controls.enabled = true;
    this.isScrambling = false;
    this.solverActive = false;
    this.solverPaused = false;
    this.solverMoves = [];
    this.solverIndex = 0;
  }

  private enqueueNextSolverMove(): void {
    if (!this.solverActive) return;
    if (this.solverIndex >= this.solverMoves.length) {
      this.solverActive = false;
      this.solverPaused = false;
      this.history = [];
      this.emitSnapshot();
      return;
    }

    const move = this.solverMoves[this.solverIndex];
    const baseMs = (move.turns === 2 ? 440 : 340) / this.speedMultiplier;
    this.queue.push({
      move,
      durationMs: Math.max(55, baseMs),
      recordInHistory: true,
      source: 'solve',
      easing: 'quartInOut',
    });
  }

  private getLayerCubies(axis: Axis, layer: number): CubieRecord[] {
    return this.cubies.filter((c) => {
      if (axis === 'x') return c.gx === layer;
      if (axis === 'y') return c.gy === layer;
      return c.gz === layer;
    });
  }

  private startQueuedAnimation(item: QueuedAnimation): void {
    const { move } = item;
    const layerCubies = this.getLayerCubies(move.axis, move.layer);

    this.pivotGroup.position.set(0, 0, 0);
    this.pivotGroup.rotation.set(0, 0, 0);
    this.pivotGroup.updateMatrixWorld(true);

    for (const c of layerCubies) {
      this.pivotGroup.attach(c.group);
    }

    soundEngine.playTurn(
      this.size,
      item.source === 'scramble' ? 0.5 : item.source === 'solve' ? 0.8 : 1.0
    );

    this.activeAnim = {
      axis: move.axis,
      layer: move.layer,
      startAngle: 0,
      targetAngle: move.turns * (Math.PI / 2),
      elapsed: 0,
      durationMs: item.durationMs,
      cubies: layerCubies,
      turns: move.turns,
      recordInHistory: item.recordInHistory,
      source: item.source,
      easing: item.easing,
    };
  }

  private finishActiveAnimation(silent = false): void {
    const anim = this.activeAnim;
    if (!anim) return;

    this.pivotGroup.rotation[anim.axis] = anim.targetAngle;
    this.pivotGroup.updateMatrixWorld(true);

    for (const c of anim.cubies) {
      this.cubeRoot.attach(c.group);

      const gx = Math.round(c.group.position.x / this.step + this.halfOffset);
      const gy = Math.round(c.group.position.y / this.step + this.halfOffset);
      const gz = Math.round(c.group.position.z / this.step + this.halfOffset);

      c.gx = Math.max(0, Math.min(this.size - 1, gx));
      c.gy = Math.max(0, Math.min(this.size - 1, gy));
      c.gz = Math.max(0, Math.min(this.size - 1, gz));

      c.group.position.set(
        (c.gx - this.halfOffset) * this.step,
        (c.gy - this.halfOffset) * this.step,
        (c.gz - this.halfOffset) * this.step
      );
      snapQuaternionOrthogonal(c.group.quaternion);
    }

    this.pivotGroup.rotation.set(0, 0, 0);
    this.activeAnim = null;

    if (silent) return;

    if (anim.turns !== 0) {
      const move: CubeMove = {
        axis: anim.axis,
        layer: anim.layer,
        turns: anim.turns,
      };
      const notation = moveToNotation(move, this.size);

      if (anim.recordInHistory) {
        this.history.push(move);
      }

      if (
        anim.source === 'manual' ||
        anim.source === 'snap' ||
        anim.source === 'redo'
      ) {
        this.moveCount++;
        this.pushNotation(notation);
      } else if (anim.source === 'undo') {
        this.moveCount = Math.max(0, this.moveCount - 1);
        this.pushNotation(notation);
      } else if (anim.source === 'solve') {
        this.solverIndex++;
        this.pushNotation(notation);
      } else if (anim.source === 'tutorial_demo') {
        this.moveCount++;
        this.tutorialCompletedSteps++;
        this.pushNotation(notation);
      } else if (anim.source === 'lesson_demo') {
        this.lessonStepIndex++;
        this.tutorialCompletedSteps++;
        this.pushNotation(notation);
      }
    }

    const justFinishedScramble =
      this.isScrambling && this.queue.length === 0;
    if (justFinishedScramble) {
      this.isScrambling = false;
    }

    const solved = this.isGeometricallySolved();
    if (solved && !this.isScrambling) {
      const wasScrambled = this.isScrambled;
      const wasLessonDemo = anim.source === 'lesson_demo';
      this.isScrambled = false;
      this.history = [];
      this.redoStack = [];
      this.solverActive = false;
      this.solverPaused = false;
      this.queue = [];
      this.tutorialTargetMove = null;
      this.tutorialRemainingSteps = 0;
      this.tutorialFeedback = 'idle';
      this.cameraTargetSpherical = null;
      this.clearGuideVisual();

      if (wasLessonDemo) {
        // Demo finished -> pause briefly so user admires solved state, then reset drill to try!
        this.lessonDemoRunning = false;
        this.clearLessonDemoTimer();
        this.lessonDemoResetTimer = window.setTimeout(() => {
          this.lessonDemoResetTimer = null;
          if (this.tutorialActive && this.tutorialTab === 'lessons') {
            this.setupLessonDrill(this.lessonIndex);
          }
        }, 900);
      } else if (wasScrambled) {
        if (this.tutorialActive && this.tutorialTab === 'lessons') {
          const lesson = BEGINNER_LESSONS[this.lessonIndex];
          if (lesson.steps.length > 0) {
            this.lessonCompleted = true;
            this.lessonStepIndex = lesson.steps.length;
          }
        }
        this.solvedTrigger++;
        soundEngine.playSolved();
        this.spawnCelebrationParticles();
      }
    } else if (
      this.solverActive &&
      !this.solverPaused &&
      this.queue.length === 0
    ) {
      this.enqueueNextSolverMove();
    } else if (this.tutorialActive && !this.isScrambling) {
      this.handleTutorialAfterMove(anim, justFinishedScramble);
    }

    this.emitSnapshot();
  }

  private handleTutorialAfterMove(
    anim: ActiveAnimation,
    justFinishedScramble: boolean
  ): void {
    // --- Structured 7-Stage Lesson Drill Mode ---
    if (this.tutorialTab === 'lessons') {
      const lesson = BEGINNER_LESSONS[this.lessonIndex];
      const lessonMoves = lesson.steps.map((s) => s.move);
      if (lessonMoves.length === 0) return;

      if (anim.source === 'lesson_demo') {
        const nextMove = lessonMoves[this.lessonStepIndex] ?? null;
        this.tutorialTargetMove = nextMove;
        this.tutorialRemainingSteps = Math.max(
          0,
          lessonMoves.length - this.lessonStepIndex
        );
        this.rebuildGuideVisual();
        if (this.tutorialAutoRotate && nextMove) {
          this.focusCameraOnGuide();
        }
        return;
      }

      if (anim.source === 'tutorial_demo') {
        this.lessonStepIndex++;
        this.lessonHalfTurnDone = false;
        this.tutorialFeedback = 'idle';
        const nextMove = lessonMoves[this.lessonStepIndex] ?? null;
        this.tutorialTargetMove = nextMove;
        this.tutorialRemainingSteps = Math.max(
          0,
          lessonMoves.length - this.lessonStepIndex
        );
        this.rebuildGuideVisual();
        if (this.tutorialAutoRotate && nextMove) {
          this.focusCameraOnGuide();
        }
        return;
      }

      if (anim.source === 'undo') {
        this.tutorialFeedback = 'idle';
        this.lessonHalfTurnDone = false;
        const expected = lessonMoves[this.lessonStepIndex] ?? null;
        this.tutorialTargetMove = expected;
        this.rebuildGuideVisual();
        if (this.tutorialAutoRotate && expected) {
          this.focusCameraOnGuide();
        }
        return;
      }

      if (
        (anim.source === 'manual' ||
          anim.source === 'snap' ||
          anim.source === 'redo') &&
        anim.turns !== 0
      ) {
        const expected = this.tutorialTargetMove;
        const isExact =
          expected !== null &&
          anim.axis === expected.axis &&
          anim.layer === expected.layer &&
          anim.turns === expected.turns;
        const isHalfOfDouble =
          expected !== null &&
          expected.turns === 2 &&
          anim.axis === expected.axis &&
          anim.layer === expected.layer &&
          (anim.turns === 1 || anim.turns === -1);

        if (isExact) {
          this.lessonStepIndex++;
          this.lessonHalfTurnDone = false;
          this.tutorialCompletedSteps++;
          this.tutorialStreak++;
          this.tutorialFeedback = 'correct';
          soundEngine.playStepSuccess();
          const nextMove = lessonMoves[this.lessonStepIndex] ?? null;
          this.tutorialTargetMove = nextMove;
          this.tutorialRemainingSteps = Math.max(
            0,
            lessonMoves.length - this.lessonStepIndex
          );
          this.rebuildGuideVisual();
          if (this.tutorialAutoRotate && nextMove) {
            this.focusCameraOnGuide();
          }
        } else if (isHalfOfDouble && !this.lessonHalfTurnDone) {
          this.lessonHalfTurnDone = true;
          this.tutorialFeedback = 'correct';
          soundEngine.playStepSuccess();
          this.tutorialTargetMove = {
            axis: expected.axis,
            layer: expected.layer,
            turns: anim.turns as 1 | -1,
          };
          this.rebuildGuideVisual();
        } else {
          this.tutorialStreak = 0;
          this.tutorialFeedback = 'wrong';
          soundEngine.playStepNudge();
        }
      }
      return;
    }

    // --- Free "Hint My Cube" Mode ---
    if (justFinishedScramble) {
      this.tutorialFeedback = 'idle';
      this.refreshTutorialTarget(true, true);
      return;
    }

    if (anim.source === 'tutorial_demo' || anim.source === 'undo') {
      this.tutorialFeedback = 'idle';
      this.refreshTutorialTarget(false, true);
      return;
    }

    if (
      (anim.source === 'manual' ||
        anim.source === 'snap' ||
        anim.source === 'redo') &&
      anim.turns !== 0
    ) {
      const target = this.tutorialTargetMove;
      const isExactMatch =
        target !== null &&
        anim.axis === target.axis &&
        anim.layer === target.layer &&
        anim.turns === target.turns;
      const isHalfOfDouble =
        target !== null &&
        target.turns === 2 &&
        anim.axis === target.axis &&
        anim.layer === target.layer &&
        (anim.turns === 1 || anim.turns === -1);

      if (isExactMatch || isHalfOfDouble) {
        this.tutorialCompletedSteps++;
        this.tutorialStreak++;
        this.tutorialFeedback = 'correct';
        soundEngine.playStepSuccess();
        this.refreshTutorialTarget(false, isExactMatch);
      } else {
        this.tutorialStreak = 0;
        this.tutorialFeedback = 'wrong';
        soundEngine.playStepNudge();
        this.refreshTutorialTarget(false, true);
      }
    }
  }

  private pushNotation(notation: string): void {
    this.recentNotations.push(notation);
    if (this.recentNotations.length > 24) {
      this.recentNotations.shift();
    }
  }

  public isGeometricallySolved(): boolean {
    const faceColorMap = new Map<string, number>();
    const tempNormal = new THREE.Vector3();

    for (const c of this.cubies) {
      for (const s of c.stickers) {
        tempNormal.copy(s.localNormal).applyQuaternion(c.group.quaternion);
        const snapped = snapVectorToCardinal(tempNormal);
        const key = `${snapped.x},${snapped.y},${snapped.z}`;
        const existing = faceColorMap.get(key);
        if (existing === undefined) {
          faceColorMap.set(key, s.colorId);
        } else if (existing !== s.colorId) {
          return false;
        }
      }
    }
    return true;
  }

  private spawnCelebrationParticles(): void {
    if (this.particles) {
      this.scene.remove(this.particles.points);
      this.particles.points.geometry.dispose();
      (this.particles.points.material as THREE.Material).dispose();
      this.particles = null;
    }

    const count = 84;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    // Warm champagne gold & pearl celebration dust
    const palette = [0xdca322, 0xf3d485, 0xedeae2, 0xd95c1c, 0xffffff];
    const tmpColor = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 1.3 + Math.random() * 0.65;

      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.sin(phi) * Math.sin(theta);
      const nz = Math.cos(phi);

      positions[i * 3] = nx * r;
      positions[i * 3 + 1] = ny * r;
      positions[i * 3 + 2] = nz * r;

      const speed = 1.9 + Math.random() * 2.8;
      velocities[i * 3] = nx * speed;
      velocities[i * 3 + 1] = ny * speed + 0.7;
      velocities[i * 3 + 2] = nz * speed;

      tmpColor.setHex(palette[i % palette.length]);
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.11,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.particles = { points, velocities, age: 0, duration: 2.1 };
  }

  // --- Weighted Magnetic 3D Face Dragging ---

  private getNDC(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  private projectToScreenPixels(worldPoint: THREE.Vector3): THREE.Vector2 {
    const p = worldPoint.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((p.x + 1) / 2) * rect.width,
      ((-p.y + 1) / 2) * rect.height
    );
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.isScrambling || this.activeAnim) return;

    const ndc = this.getNDC(e.clientX, e.clientY);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactableMeshes, false);

    if (hits.length === 0) return;

    const hit = hits[0];
    const cubie = hit.object.userData.cubie as CubieRecord | undefined;
    if (!cubie || !hit.face) return;

    if (this.solverActive) {
      this.stopSolver();
    }

    this.controls.enabled = false;

    const worldNormal = hit.face.normal
      .clone()
      .transformDirection(hit.object.matrixWorld);
    const faceNormal = snapVectorToCardinal(worldNormal);

    let t1: THREE.Vector3;
    let t2: THREE.Vector3;
    if (Math.abs(faceNormal.x) > 0.5) {
      t1 = new THREE.Vector3(0, 1, 0);
      t2 = new THREE.Vector3(0, 0, 1);
    } else if (Math.abs(faceNormal.y) > 0.5) {
      t1 = new THREE.Vector3(1, 0, 0);
      t2 = new THREE.Vector3(0, 0, 1);
    } else {
      t1 = new THREE.Vector3(1, 0, 0);
      t2 = new THREE.Vector3(0, 1, 0);
    }

    const originPx = this.projectToScreenPixels(hit.point);
    const p1 = this.projectToScreenPixels(hit.point.clone().add(t1));
    const p2 = this.projectToScreenPixels(hit.point.clone().add(t2));
    const s1 = p1.sub(originPx).normalize();
    const s2 = p2.sub(originPx).normalize();

    this.dragState = {
      pointerId: e.pointerId,
      cubie,
      faceNormal,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityPxPerSec: 0,
      t1,
      t2,
      s1,
      s2,
      locked: false,
      chosenAxis: null,
      chosenLayer: 0,
      chosenScreenDir: null,
      rotSign: 1,
      targetAngle: 0,
      displayedAngle: 0,
      cubies: [],
    };
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.dragState) {
      if (!this.userOrbiting && !this.isScrambling) {
        const ndc = this.getNDC(e.clientX, e.clientY);
        this.raycaster.setFromCamera(ndc, this.camera);
        const hits = this.raycaster.intersectObjects(
          this.interactableMeshes,
          false
        );
        const nextHover =
          hits.length > 0
            ? (hits[0].object.userData.cubie as CubieRecord)
            : null;
        if (nextHover !== this.hoveredCubie) {
          this.hoveredCubie = nextHover;
          this.renderer.domElement.style.cursor = nextHover ? 'grab' : 'default';
        }
      }
      return;
    }

    if (e.pointerId !== this.dragState.pointerId) return;

    const drag = this.dragState;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);

    if (!drag.locked) {
      // Deliberate threshold so casual touches don't twist a slice
      if (dist < DRAG_LOCK_THRESHOLD_PX) return;

      const deltaVec = new THREE.Vector2(dx, dy);
      const dot1 = deltaVec.dot(drag.s1);
      const dot2 = deltaVec.dot(drag.s2);

      const useFirst = Math.abs(dot1) >= Math.abs(dot2);
      const dragTangent = useFirst ? drag.t1 : drag.t2;
      const screenDir = useFirst ? drag.s1 : drag.s2;

      const rotVec = new THREE.Vector3().crossVectors(
        drag.faceNormal,
        dragTangent
      );
      let axis: Axis = 'x';
      let rotSign: 1 | -1 = 1;

      if (Math.abs(rotVec.x) > 0.5) {
        axis = 'x';
        rotSign = rotVec.x > 0 ? 1 : -1;
      } else if (Math.abs(rotVec.y) > 0.5) {
        axis = 'y';
        rotSign = rotVec.y > 0 ? 1 : -1;
      } else {
        axis = 'z';
        rotSign = rotVec.z > 0 ? 1 : -1;
      }

      const layer =
        axis === 'x'
          ? drag.cubie.gx
          : axis === 'y'
            ? drag.cubie.gy
            : drag.cubie.gz;

      const layerCubies = this.getLayerCubies(axis, layer);
      this.pivotGroup.position.set(0, 0, 0);
      this.pivotGroup.rotation.set(0, 0, 0);
      this.pivotGroup.updateMatrixWorld(true);
      for (const c of layerCubies) {
        this.pivotGroup.attach(c.group);
      }

      drag.locked = true;
      drag.chosenAxis = axis;
      drag.chosenLayer = layer;
      drag.chosenScreenDir = screenDir;
      drag.rotSign = rotSign;
      drag.cubies = layerCubies;
      this.renderer.domElement.style.cursor = 'grabbing';
    }

    if (drag.locked && drag.chosenAxis && drag.chosenScreenDir) {
      const now = performance.now();
      const dt = Math.max(0.001, (now - drag.lastTime) / 1000);
      const stepDx = e.clientX - drag.lastX;
      const stepDy = e.clientY - drag.lastY;
      const stepProj =
        stepDx * drag.chosenScreenDir.x + stepDy * drag.chosenScreenDir.y;
      drag.velocityPxPerSec =
        drag.velocityPxPerSec * 0.65 + (stepProj / dt) * 0.35;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      drag.lastTime = now;

      // Subtract initial deadzone so movement starts smoothly from 0
      const rawProjPx =
        dx * drag.chosenScreenDir.x + dy * drag.chosenScreenDir.y;
      const effectivePx =
        Math.sign(rawProjPx) *
        Math.max(0, Math.abs(rawProjPx) - DRAG_LOCK_THRESHOLD_PX * 0.75);

      const linearAngle =
        drag.rotSign * (effectivePx / PIXELS_PER_QUARTER_TURN) * (Math.PI / 2);
      const weightedAngle = applyMagneticResistance(linearAngle);
      drag.targetAngle = Math.max(
        -Math.PI * 1.1,
        Math.min(Math.PI * 1.1, weightedAngle)
      );
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;

    const drag = this.dragState;
    this.dragState = null;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = this.hoveredCubie ? 'grab' : 'default';

    if (!drag.locked || !drag.chosenAxis) return;

    const quarter = Math.PI / 2;
    const ratio = drag.targetAngle / quarter;
    const absRatio = Math.abs(ratio);
    let rawTurns = 0;

    if (absRatio >= 1.42) {
      rawTurns = Math.sign(ratio) * 2;
    } else if (absRatio >= COMMIT_RATIO_THRESHOLD) {
      rawTurns = Math.sign(ratio);
    } else {
      // Deliberate flick check only if dragged well past magnetic hold
      const flickDir = Math.sign(drag.rotSign * drag.velocityPxPerSec);
      if (
        Math.abs(drag.velocityPxPerSec) > FLICK_VELOCITY_THRESHOLD &&
        Math.abs(drag.targetAngle) > FLICK_MIN_ANGLE_RAD &&
        flickDir === Math.sign(drag.targetAngle)
      ) {
        rawTurns = flickDir;
      }
    }

    const normalizedTurns: 1 | -1 | 2 | 0 =
      rawTurns === 0
        ? 0
        : rawTurns === 2 || rawTurns === -2
          ? 2
          : (rawTurns as 1 | -1);

    const targetAngle = rawTurns * quarter;

    if (normalizedTurns !== 0) {
      this.redoStack = [];
      soundEngine.playTurn(this.size, 0.95);
    } else {
      soundEngine.playDetent();
    }

    this.activeAnim = {
      axis: drag.chosenAxis,
      layer: drag.chosenLayer,
      startAngle: drag.displayedAngle,
      targetAngle,
      elapsed: 0,
      durationMs: normalizedTurns === 0 ? 210 : 250,
      cubies: drag.cubies,
      turns: normalizedTurns,
      recordInHistory: normalizedTurns !== 0,
      source: 'snap',
      easing: 'quartOut',
    };
  };

  // --- Main Render Loop ---

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const now = performance.now();
    const dtMs = Math.min(50, now - this.lastFrameTime);
    const dtSec = dtMs / 1000;
    this.lastFrameTime = now;

    // Smoothly damp live drag rotation so slices feel heavy & magnetic
    if (this.dragState && this.dragState.locked && this.dragState.chosenAxis) {
      const follow = 1 - Math.exp(-22 * dtSec);
      this.dragState.displayedAngle +=
        (this.dragState.targetAngle - this.dragState.displayedAngle) * follow;
      this.pivotGroup.rotation[this.dragState.chosenAxis] =
        this.dragState.displayedAngle;
    }

    // Dequeue next animation if idle
    if (!this.activeAnim && !this.dragState && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.startQueuedAnimation(next);
    }

    // Advance active layer turn animation
    if (this.activeAnim) {
      this.activeAnim.elapsed += dtMs;
      const rawT = Math.min(
        1,
        this.activeAnim.elapsed / this.activeAnim.durationMs
      );
      const eased =
        this.activeAnim.easing === 'quartOut'
          ? easeOutQuart(rawT)
          : easeInOutQuart(rawT);

      this.pivotGroup.rotation[this.activeAnim.axis] =
        this.activeAnim.startAngle +
        (this.activeAnim.targetAngle - this.activeAnim.startAngle) * eased;

      if (rawT >= 1) {
        this.finishActiveAnimation();
      }
    }

    // Subtle breathing pulse on 3D Learning Guide
    if (this.guideMaterials.length > 0) {
      this.guidePulsePhase += dtSec * 3.1;
      const pulse = 0.5 + 0.5 * Math.sin(this.guidePulsePhase);
      if (this.guideMaterials[0]) {
        this.guideMaterials[0].opacity = 0.24 + pulse * 0.3;
      }
      if (this.guideMaterials[1]) {
        this.guideMaterials[1].opacity = 0.72 + pulse * 0.25;
      }
    }

    // Smooth spherical camera orbit to frame the active tutorial slice clearly
    if (this.cameraTargetSpherical) {
      if (this.userOrbiting) {
        this.cameraTargetSpherical = null;
      } else {
        const currentSph = new THREE.Spherical().setFromVector3(
          this.camera.position
        );
        const targetSph = this.cameraTargetSpherical;
        const alpha = 1 - Math.exp(-5.4 * dtSec);

        // Shortest angular wrap for theta (azimuth)
        let dTheta = targetSph.theta - currentSph.theta;
        while (dTheta > Math.PI) dTheta -= Math.PI * 2;
        while (dTheta < -Math.PI) dTheta += Math.PI * 2;

        currentSph.theta += dTheta * alpha;
        currentSph.phi += (targetSph.phi - currentSph.phi) * alpha;
        currentSph.radius += (targetSph.radius - currentSph.radius) * alpha;
        currentSph.makeSafe();

        this.camera.position.setFromSpherical(currentSph);
        this.camera.lookAt(0, 0, 0);

        if (
          Math.abs(dTheta) < 0.012 &&
          Math.abs(targetSph.phi - currentSph.phi) < 0.012 &&
          Math.abs(targetSph.radius - currentSph.radius) < 0.03
        ) {
          this.camera.position.setFromSpherical(targetSph);
          this.camera.lookAt(0, 0, 0);
          this.cameraTargetSpherical = null;
        }
      }
    }

    // Subtle cinematic orbit during auto-solve when user isn't steering
    if (this.solverActive && !this.solverPaused && !this.userOrbiting) {
      const orbitSpeed = 0.24 * dtSec;
      const x = this.camera.position.x;
      const z = this.camera.position.z;
      const cos = Math.cos(orbitSpeed);
      const sin = Math.sin(orbitSpeed);
      this.camera.position.x = x * cos - z * sin;
      this.camera.position.z = x * sin + z * cos;
    }

    // Update celebration particles
    if (this.particles) {
      this.particles.age += dtSec;
      const t = this.particles.age / this.particles.duration;
      if (t >= 1) {
        this.scene.remove(this.particles.points);
        this.particles.points.geometry.dispose();
        (this.particles.points.material as THREE.Material).dispose();
        this.particles = null;
      } else {
        const posAttr = this.particles.points.geometry.getAttribute(
          'position'
        ) as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const vel = this.particles.velocities;
        const dragFactor = Math.pow(0.24, dtSec);
        for (let i = 0; i < arr.length; i += 3) {
          vel[i] *= dragFactor;
          vel[i + 1] = vel[i + 1] * dragFactor - 1.15 * dtSec;
          vel[i + 2] *= dragFactor;
          arr[i] += vel[i] * dtSec;
          arr[i + 1] += vel[i + 1] * dtSec;
          arr[i + 2] += vel[i + 2] * dtSec;
        }
        posAttr.needsUpdate = true;
        (this.particles.points.material as THREE.PointsMaterial).opacity =
          Math.pow(1 - t, 1.6);
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private handleResize(): void {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private emitSnapshot(): void {
    const solved = this.isGeometricallySolved();
    this.onSnapshot({
      size: this.size,
      isSolved: solved,
      isScrambled: this.isScrambled,
      isAnimating: Boolean(this.activeAnim || this.queue.length > 0),
      isScrambling: this.isScrambling,
      moveCount: this.moveCount,
      canUndo: this.history.length > 0 && !this.isScrambling,
      canRedo: this.redoStack.length > 0 && !this.isScrambling,
      historyLength: this.history.length,
      solver: {
        active: this.solverActive,
        paused: this.solverPaused,
        totalSteps: this.solverMoves.length,
        currentStep: this.solverIndex,
        moves: this.solverMoves,
      },
      tutorial: {
        active: this.tutorialActive,
        tab: this.tutorialTab,
        lessonIndex: this.lessonIndex,
        lessonStepIndex: this.lessonStepIndex,
        lessonCompleted: this.lessonCompleted,
        lessonDemoRunning: this.lessonDemoRunning,
        show3DHints: this.tutorialShow3DHints,
        autoRotateCamera: this.tutorialAutoRotate,
        targetMove: this.tutorialTargetMove,
        explanation: this.tutorialTargetMove
          ? explainMove(this.tutorialTargetMove, this.size)
          : null,
        remainingSteps: this.tutorialRemainingSteps,
        totalSteps: this.tutorialTotalSteps,
        completedSteps: this.tutorialCompletedSteps,
        streak: this.tutorialStreak,
        feedback: this.tutorialFeedback,
      },
      lastMoveNotation:
        this.recentNotations.length > 0
          ? this.recentNotations[this.recentNotations.length - 1]
          : null,
      recentNotations: [...this.recentNotations],
      solvedTrigger: this.solvedTrigger,
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.clearLessonDemoTimer();
    this.clearGuideVisual();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    this.sharedBodyGeo?.dispose();
    this.sharedTileGeo?.dispose();
    this.grainTex.dispose();
    this.bodyMaterial.dispose();
    this.coreMaterial.dispose();
    this.coreMesh.geometry.dispose();
    this.stickerMaterials.forEach((m) => m.dispose());
    this.dimmedStickerMaterial.dispose();
    this.shadowMaterial.map?.dispose();
    this.shadowMaterial.dispose();
    this.shadowMesh.geometry.dispose();
    this.plinthRingMat.dispose();
    this.plinthRing.geometry.dispose();
    this.envRT.dispose();
    this.controls.dispose();
    this.renderer.dispose();

    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}

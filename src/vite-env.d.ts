/// <reference types="vite/client" />

/** Only in the desktop version (electron/preload.cjs). */
interface Window {
  fidaiDesktop?: {
    toggleFullscreen(): void;
    isFullscreen(): Promise<boolean>;
    onFullscreen(fn: (on: boolean) => void): void;
    onClosing(save: () => Promise<void>): void;
    quit(): void;
  };
}

interface ThreeGameDiagnostics {
  frame: number;
  elapsed: number;
  score: number;
  targetScore: number;
  complete: boolean;
  player: {
    position: { x: number; y: number; z: number };
    speed: number;
    grounded: boolean;
    vy: number;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
  game?: Record<string, unknown>;
}

interface ThreeGameTestHooks {
  /** Re-seed the game RNG; all gameplay randomness must flow through it. */
  seed(value: number): void | Promise<void>;
  /** Acknowledge after setup/assets are ready; throw for unknown states. */
  setState(name: string): { state: string } | Promise<{ state: string }>;
  /** Stop simulation/state transitions immediately; keep rendering. Await optional synchronization. */
  setPausedForScreenshot(paused: boolean): void | Promise<void>;
  /** Stabilize ambient/idle visuals without requiring an unpaused simulation tick. */
  setReducedMotion(enabled: boolean): void | Promise<void>;
  /** Hide debug UI (lil-gui) before capturing. */
  hideDebugUi(hidden: boolean): void | Promise<void>;
  lookAt?(x: number, z: number): void;
  targets?(): Record<string, { x: number; z: number }>;
  teleport?(x: number, z: number): void;
  setHour?(h: number): void;
  input?(action: string, down: boolean): void;
  give?(items: Record<string, number>): void;
  step?(seconds: number): void;
  grantWeapon?(weapon: string): void;
  landmarks?(): { id: string; x: number; z: number }[];
  setLang?(lang: string): void;
  animals?(): { id: string; species: string; x: number; y: number; z: number; alive: boolean; skinned: boolean }[];
  aimAt?(x: number, y: number, z: number): void;
  rides?(): { kind: string; x: number; y: number; z: number; speed: number; flying: boolean; crashed: boolean; reason?: string; yaw: number; pitch: number; roll: number; gamma: number; beta: number; stalled: boolean; slip: number; yawRate: number; air: boolean }[];
  ceasefire?(on: boolean): void;
  /** the Criquet's instruments, plus how far the flaps have travelled (0..1) */
  gauges?(): { speed: number; alt: number; vs: number; throttle: number; stall: boolean; brake: boolean; rpm: number; engine: 'off' | 'starting' | 'on'; flaps: number; trim: number; heading: number; flapPos: number };
  pilot?(x: number, alt: number, z: number, yaw: number, speed: number, flaps?: number): void;
  save?(): Promise<string>;
  bolts?(): { x: number; y: number; z: number }[];
  /** the streamed lands beyond the valley */
  frontier?(): {
    seed: number;
    live: number;
    generated: number;
    pending: number;
    horizon: number;
    trees: number;
    rocks: number;
    resources: Record<string, number>;
    sites: { id: string; kind: string; x: number; z: number; name: string }[];
  };
  newWorld?(seed: number): void;
  /** the generated fidāʾī: whether it stands in for the procedural rig, and its clip */
  hero?(): { shown: boolean; state: 'idle' | 'walk'; clips: string[]; mode: 'generated' | 'procedural' } | null;
  heroMode?(m: 'generated' | 'procedural'): void;
  /** put the player `h` metres above the ground, falling */
  lift?(h: number): void;
  placeRide?(kind: string, x: number, z: number, yaw: number, speed?: number): void;
  /** the Criquet's landing guide: usable runway ends with their glide path (deg), and the live guidance */
  approach?(): {
    assist: boolean;
    runways: { id: string; glide: number; x: number; z: number; yaw: number; elev: number }[];
    guide: { runway: string; phase: string; along: number; cross: number; high: number; papi: number; advice: string; turn: number; terrain: boolean } | null;
    shown: boolean;
    markers: boolean;
  };
  /** switch the landing assist, optionally pointing the guide at a runway end first */
  assist?(on: boolean, runway?: string): void;
  sites?(x: number, z: number, r: number): { id: string; kind: string; x: number; z: number; r: number; name: string; biome: string }[];
  ground?(x: number, z: number): number;
  mapMode?(m: 'valley' | 'region'): void;
  /** where a loaded weapon model sits in gun space (size, min, max); null while the procedural one is used */
  /** projectiles in flight, debris, particles, slow motion, cloth and hair points */
  physics?(): {
    flying: { x: number; y: number; z: number; vy: number; speed: number }[];
    shards: number;
    broken: number;
    particles: number;
    pace: number;
    /** bullet holes and spent cases in the world */
    holes: number;
    cases: number;
    cloth: number[][];
    hair: number[];
  };
  /** height of the rig's ankles over the ground under each */
  feet?(): number[];
  /** everyone: body in use, triangles, whether the graphics card holds their bones, cloth points, hat to head */
  people?(): { outfit: string; variant: number; level: number; visible: boolean; x: number; y: number; z: number; triangles: number; boneTexture: boolean; clothes: number[]; hat: number }[];
  /** plants and stones drawn in full detail, per kind */
  flora?: () => Record<string, number>;
  /** height of each mount's hooves over the ground under them */
  hooves?(): { kind: string; speed: number; heights: number[] }[];
  /** getting on, riding, getting off: how far along, how low a camel has knelt (m), where the rider's pelvis is */
  rider?(): { state: string; progress: number; settling: boolean; down: number; seat: number[] };
  hurt?(amount: number): void;
  /** lit meshes with corners that have no normal (each can turn a pixel invalid), and how many */
  bareNormals?(): Record<string, number>;
  settlements?(): { name: string; triangles: number; top: number; width: number }[];
  weaponModel?(kind: string): { size: number[]; min: number[]; max: number[] } | null;
  arrows?(): { x: number; y: number; z: number }[];
  camp?(): { kind: string; x: number; z: number; ix: number; iz: number }[];
  colliders?(x: number, z: number, r: number): { tag: string; kind: 'box' | 'circle'; x: number; z: number; r: number; hx: number; hz: number; angle: number; bottom: number; top: number }[];
  harvestables?(kind: string): { id: number; x: number; z: number; scale: number }[];
  stress?(radius: number): void;
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
}

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { WorldPass, type LightState } from '../render/WorldPass';

export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Count every pass of a frame (shadow + main + post), reset manually in the loop.
  renderer.info.autoReset = false;
  return renderer;
}

/** True when WebGL runs on a CPU rasteriser (CI machines, blocklisted GPUs). */
export function isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
}

export type Quality = 'high' | 'medium' | 'low';

/** Film grade in one pass: contrast, split toning, saturation, warmth, vignette, damage and grain. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.75 },
    uWarm: { value: 0.06 },
    uDamage: { value: 0 },
    uDesat: { value: 0 },
    uNight: { value: 0 },
    uGrain: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVignette, uWarm, uDamage, uDesat, uNight, uGrain; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      // contrast around middle grey, in log space so highlights roll off instead of clipping
      vec3 lg = log2(max(c.rgb, vec3(1e-4)) / 0.18);
      c.rgb = 0.18 * exp2(lg * 1.03);
      float y = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = max(vec3(0.0), mix(vec3(y), c.rgb, 0.96 - 0.12 * uNight));
      // split toning: cool shade, warm light
      float hi = smoothstep(0.04, 0.7, y);
      c.rgb *= mix(vec3(0.94, 1.0, 1.09), vec3(1.035, 1.0, 0.955), hi);
      c.rgb *= mix(1.0, smoothstep(0.85, 0.28, d), uVignette * 0.55);
      c.rgb += vec3(uWarm, uWarm * 0.45, -uWarm * 0.3) * c.rgb;
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(c.rgb, vec3(l), uDesat);
      c.rgb = mix(c.rgb, vec3(l * 1.2, l * 0.15, l * 0.1), uDamage * smoothstep(0.2, 0.75, d));
      float g = fract(sin(dot(vUv + fract(uGrain), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c.rgb *= 1.0 + g * 0.035 * step(1e-5, uGrain);
      gl_FragColor = c;
    }`,
};

export class RenderPipeline {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  /** scene + volumetric light, traced rays and motion blur (medium and high) */
  readonly world: WorldPass;
  /** the bare scene, for the low preset and CPU rasterisers */
  private readonly plain: RenderPass;
  maxDpr = 1.75;
  quality: Quality = 'high';
  private last = 0;

  constructor(
    readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    readonly camera: THREE.PerspectiveCamera,
    private readonly light: LightState,
    private readonly software: boolean,
  ) {
    this.composer = new EffectComposer(renderer);
    this.plain = new RenderPass(scene, camera);
    this.composer.addPass(this.plain);
    this.world = new WorldPass(scene, camera, light);
    this.composer.addPass(this.world);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.32, 0.35, 0.92);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  /** Resolution scale and effects per preset; the next resize() applies the new DPR. */
  setQuality(q: Quality): void {
    this.quality = q;
    this.maxDpr = q === 'high' ? 1.75 : q === 'medium' ? 1.25 : 0.75;
    this.bloom.enabled = q !== 'low';
    this.world.enabled = q !== 'low';
    this.plain.enabled = q === 'low';
    if (q !== 'low') {
      const high = q === 'high';
      this.world.configure({ samples: high ? 4 : 2, volumeSteps: high ? 28 : 14, rays: high, motionBlur: true });
    }
    this.light.atmosphere.setQuality(q, this.software);
  }

  resize(): boolean {
    const canvas = this.renderer.domElement;
    const width = Math.max(1, Math.floor(canvas.clientWidth));
    const height = Math.max(1, Math.floor(canvas.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const bw = Math.floor(width * dpr);
    const bh = Math.floor(height * dpr);
    if (canvas.width === bw && canvas.height === bh) return false;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    // bloom at reduced resolution
    this.bloom.resolution.set(width * 0.5, height * 0.5);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    return true;
  }

  /**
   * Run a shader precompile as if drawing the scene pass: materials compiled
   * for the canvas (sRGB, tone mapped) are different programs from the ones
   * the HDR buffers need, and would all be compiled again on first sight.
   */
  forScene<T>(compile: () => T): T {
    const keep = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer.readBuffer);
    const out = compile();
    this.renderer.setRenderTarget(keep);
    return out;
  }

  bakeSky(): void {
    this.light.atmosphere.render(this.renderer, this.light.hour, 0);
  }

  render(): void {
    this.renderer.info.reset();
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.light.atmosphere.render(this.renderer, this.light.hour, this.world.motion ? dt : 0);
    this.composer.render();
  }
}

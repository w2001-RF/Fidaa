import * as THREE from 'three';
import { groundLayers } from '../assets/Pbr';

type Layers = { uSoil: { value: THREE.Texture }; uRock: { value: THREE.Texture } };
let layers: Layers | null = null;
function shared(): Layers {
  if (!layers) {
    const g = groundLayers();
    layers = { uSoil: { value: g.soil }, uRock: { value: g.rock } };
  }
  return layers;
}

const VARYINGS = 'varying vec3 vGPos; varying vec3 vGNor;\n';
const VERTEX = `#include <begin_vertex>
  #ifdef USE_INSTANCING
    mat4 gm = modelMatrix * instanceMatrix;
  #else
    mat4 gm = modelMatrix;
  #endif
  vGPos = (gm * vec4(transformed, 1.0)).xyz;
  vGNor = mat3(gm) * objectNormal;`;

/** Rock projected from three sides, so cliffs do not stretch. xyz: normal push, w: brightness. */
const ROCK_GLSL = /* glsl */ `
  uniform sampler2D uSoil, uRock;
  struct RockSample { vec3 push; float height; float tone; };
  RockSample rockTri(vec3 p, vec3 n, float s){
    vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
    vec4 x = texture2D(uRock, p.zy * s), y = texture2D(uRock, p.xz * s), z = texture2D(uRock, p.xy * s);
    vec2 nx = x.rg * 2.0 - 1.0, ny = y.rg * 2.0 - 1.0, nz = z.rg * 2.0 - 1.0;
    RockSample r;
    r.push = vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz.x, nz.y, 0.0) * w.z;
    r.height = x.b * w.x + y.b * w.y + z.b * w.z;
    r.tone = x.a * w.x + y.a * w.y + z.a * w.z;
    return r;
  }
  /** sedimentary beds: warm and pale layers, warped so they do not run dead level */
  vec3 strata(vec3 p, float h){
    float y = p.y * 0.34 + sin(p.x * 0.031 + p.z * 0.017) * 0.9 + sin(p.z * 0.053) * 0.5 + h * 0.5;
    float b = 0.5 + 0.3 * sin(y * 2.4) + 0.2 * sin(y * 6.1 + 1.0);
    return mix(vec3(0.8, 0.72, 0.68), vec3(1.16, 1.06, 0.96), b);
  }
`;

/**
 * Terrain surface: soil on the flats and rock on the slopes (masked by the
 * slope and each layer's height), both with relief lighting; close to the eye
 * the soil's pebbles and ripples are displaced by marching the view ray
 * through its height field (parallax occlusion).
 */
export function groundMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared());
    s.vertexShader = VARYINGS + s.vertexShader.replace('#include <begin_vertex>', VERTEX);
    s.fragmentShader = VARYINGS + ROCK_GLSL + s.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 gN = normalize(vGNor); vec3 gV = cameraPosition - vGPos; float gDist = length(gV); gV /= gDist;
        const float SCALE = 1.0 / 2.6;
        vec2 gUv = vGPos.xz * SCALE; vec2 gDx = dFdx(gUv), gDy = dFdy(gUv);
        float near = (1.0 - smoothstep(9.0, 17.0, gDist)) * smoothstep(0.75, 0.92, gN.y) * smoothstep(0.06, 0.2, gV.y);
        if (near > 0.0) {
          vec2 stp = -gV.xz / max(gV.y, 0.12) * 0.06 * SCALE * near / 12.0;
          float layer = 1.0, hh = textureGrad(uSoil, gUv, gDx, gDy).b, prevGap = 0.0;
          for (int i = 0; i < 12; i++) {
            float gap = layer - hh; if (gap <= 0.0) { gUv -= stp * (-gap / max(prevGap - gap, 1e-4)); break; }
            prevGap = gap; layer -= 1.0 / 12.0; gUv += stp; hh = textureGrad(uSoil, gUv, gDx, gDy).b;
          }
        }
        vec4 soil = textureGrad(uSoil, gUv, gDx, gDy);
        // a second, much larger reading of the same layer hides the tiling
        vec4 broad = texture2D(uSoil, vGPos.zx * 0.021 + 0.3);
        RockSample rk = rockTri(vGPos, gN, 0.17);
        RockSample rkBig = rockTri(vGPos + 31.0, gN, 0.031);
        float gSlope = 1.0 - gN.y + (rk.height - 0.5) * 0.14 + (broad.b - 0.45) * 0.1 - (soil.b - 0.4) * 0.06;
        float gRock = smoothstep(0.13, 0.24, gSlope);
        vec3 soilTone = vec3(soil.a * (0.78 + broad.b * 0.62) * 1.1);
        vec3 rockTone = strata(vGPos, rkBig.height) * (rk.tone * 0.75 + 0.18) * (0.6 + rkBig.tone * 0.62) * 1.12;
        diffuseColor.rgb *= mix(soilTone, rockTone, gRock);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.97 - soil.b * 0.12, 0.86 - rk.height * 0.12, gRock);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 sn = soil.rg * 2.0 - 1.0;
        float gFade = 1.0 - smoothstep(60.0, 260.0, gDist) * 0.6;
        vec3 push = mix(vec3(sn.x, 0.0, sn.y) * 0.85, rk.push * 0.9 + rkBig.push * 1.3, gRock) * gFade;
        normal = normalize((viewMatrix * vec4(normalize(gN + push), 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => 'ground-layers';
  return m;
}

/** Crusts of ochre and grey, in rosettes a few centimetres across, on the faces the weather reaches. */
const LICHEN = /* glsl */ `
  { vec3 q = vGPos * 7.0; vec3 cell = floor(q); float ring = 9.0, pick = 0.0;
    for (int k = 0; k < 8; k++) {
      vec3 c = cell + vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
      vec3 r = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
      float d = length(q - c + 0.5 - r) / (0.12 + r.x * 0.42); if (r.y > 0.45 && d < ring) { ring = d; pick = r.z; }
    }
    float crust = (1.0 - smoothstep(0.75, 1.0, ring + (rk.height - 0.5) * 0.9)) * smoothstep(-0.2, 0.5, gN.y) * (0.65 + 0.35 * smoothstep(0.2, 0.8, ring));
    diffuseColor.rgb = mix(diffuseColor.rgb, pick < 0.35 ? vec3(0.42, 0.23, 0.05) : vec3(0.36, 0.36, 0.28), crust * 0.6); }`;

/** Loose boulders: the same rock as the cliffs, over their vertex colours; `lichen` for those seen close. */
export function rockMaterial(lichen = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared());
    s.vertexShader = VARYINGS + s.vertexShader.replace('#include <begin_vertex>', VERTEX);
    s.fragmentShader = VARYINGS + ROCK_GLSL + s.fragmentShader
      .replace('#include <map_fragment>', `vec3 gN = normalize(vGNor); RockSample rk = rockTri(vGPos, gN, 0.42);
        diffuseColor.rgb *= (rk.tone * 0.9 + 0.3) * mix(vec3(1.0), strata(vGPos * 3.0, rk.height), 0.4);
        // dust settles on the tops
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.47, 0.29, 0.15), smoothstep(0.72, 1.0, gN.y) * 0.4 * (1.0 - rk.height * 0.6));${lichen ? LICHEN : ''}`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(normalize(gN + rk.push * 0.8), 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => (lichen ? 'boulder-lichen' : 'boulder');
  return m;
}

/**
 * Tree crowns: the blobs are cut into sprays of leaves, eaten away toward the
 * silhouette, each leaf with its own tilt and shade, and lit through from behind.
 * Call from an existing onBeforeCompile (the crowns also sway).
 */
export function leafCut(s: THREE.WebGLProgramParametersWithUniforms): void {
  s.vertexShader = 'varying vec3 vLeaf;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLeaf = position;');
  s.fragmentShader = /* glsl */ `varying vec3 vLeaf;
    vec3 lh(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    ` + s.fragmentShader
    .replace('#include <map_fragment>', /* glsl */ `
      float leafPx = length(fwidth(vLeaf)) * 6.5; float leafOn = 1.0 - smoothstep(0.45, 1.1, leafPx);
      vec3 leafTilt = vec3(0.0); float leafTone = 0.5;
      if (leafOn > 0.0) {
        vec3 lp = vLeaf * 6.5, li = floor(lp - 0.5); float best = 9.0;
        for (int k = 0; k < 8; k++) {
          vec3 c = li + vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1); vec3 r = lh(c);
          vec3 q = lp - c - 0.2 - r * 0.6; vec3 ax = normalize(r - 0.5);
          // leaves are longer than they are wide
          float along = dot(q, ax); float d = length(q - ax * along * 0.62);
          if (d < best) { best = d; leafTilt = r - 0.5; leafTone = r.y; }
        }
        float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        if (best > mix(9.0, mix(0.26, 0.62, smoothstep(0.1, 0.75, facing)), leafOn)) discard;
      }
      diffuseColor.rgb *= mix(1.0, 0.62 + leafTone * 0.75, leafOn);`)
    .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + leafTilt * 1.1 * leafOn);')
    .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.9, 1.0, 0.45) * directionalLights[0].color
          * pow(saturate(dot(-normalize(vViewPosition), directionalLights[0].direction)), 3.0) * 0.1;
      #endif`);
}

import * as THREE from 'three';
import { PeriodicNoise, clamp } from '../utils/noise';

/**
 * The one surface shared by people, animals and vehicles: a single 256 px
 * relief map (red-green: woven cloth, blue-alpha: strands of hair, wood grain
 * and creased leather) and, per vertex, what the thing is made of. That number
 * picks the relief, roughness, metalness and sheen, so a whole character with
 * skin, wool, leather and brass is still one draw call and one texture.
 */
let relief: THREE.DataTexture | null = null;

function reliefMap(): THREE.DataTexture {
  if (relief) return relief;
  const n = 256;
  const noise = new PeriodicNoise(1945);
  const weave = new Float32Array(n * n);
  const strand = new Float32Array(n * n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const u = x / n;
      const v = y / n;
      const i = y * n + x;
      // plain weave: warp and weft take turns on top, the yarn uneven
      const a = u * 32 + noise.fbm(u, v, 4, 2) * 0.12;
      const b = v * 32 + noise.fbm(u, v, 5, 2) * 0.12;
      const over = (Math.floor(a) + Math.floor(b)) % 2 === 0;
      const warp = Math.sin((a % 1) * Math.PI);
      const weft = Math.sin((b % 1) * Math.PI);
      weave[i] = (over ? warp * (0.6 + 0.4 * weft) : weft * (0.6 + 0.4 * warp)) * 0.7 + noise.fbm(u, v, 24, 2) * 0.35;
      // strands run along u: noise stretched that way
      let h = 0;
      for (const [fu, fv, amp] of [[2, 28, 0.5], [3, 61, 0.35], [5, 113, 0.2]]) {
        const w = noise.fbm(u, v, 3, 2) * 0.03;
        h += Math.sin((v + w) * fv * Math.PI * 2 + 3 * Math.sin(u * fu * Math.PI * 2 + Math.round((v + w) * fv) * 2.4)) * amp;
      }
      strand[i] = h * 0.5;
    }
  }
  const out = new Uint8Array(n * n * 4);
  const slope = (h: Float32Array, x: number, y: number) => {
    const at = (i: number, j: number) => h[((j + n) % n) * n + ((i + n) % n)];
    return [at(x - 1, y) - at(x + 1, y), at(x, y - 1) - at(x, y + 1)];
  };
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const o = (y * n + x) * 4;
      const w = slope(weave, x, y);
      const s = slope(strand, x, y);
      out.set([w[0], w[1], s[0], s[1]].map((d) => (clamp(d * 0.6, -1, 1) * 0.5 + 0.5) * 255), o);
    }
  }
  relief = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
  relief.minFilter = THREE.LinearMipmapLinearFilter;
  relief.magFilter = THREE.LinearFilter;
  relief.generateMipmaps = true;
  relief.anisotropy = 4;
  relief.needsUpdate = true;
  return relief;
}

/** relief strength, relief repeats per metre, roughness, metalness, sheen; w of the first: weave (0) or strands (1) */
const TABLE = /* glsl */ `
  const vec4 SURF[14] = vec4[14](
    vec4(0.10, 9.0, 0.56, 1.0),  // skin: faint creases
    vec4(0.42, 7.0, 0.93, 0.0),  // wool
    vec4(0.42, 7.0, 0.93, 0.0),  // striped wool
    vec4(0.24, 10.0, 0.86, 0.0),  // cotton
    vec4(0.22, 5.0, 0.52, 1.0),  // leather
    vec4(0.55, 4.0, 0.72, 1.0),  // hair, fur
    vec4(0.0, 1.0, 0.08, 0.0),   // eyes, noses
    vec4(0.05, 3.0, 0.34, 1.0),  // bare metal
    vec4(0.25, 6.0, 0.5, 1.0),   // horn, hoof
    vec4(0.03, 2.0, 0.55, 0.0),  // army paint
    vec4(0.5, 1.6, 0.78, 1.0),   // wood
    vec4(0.18, 3.0, 0.9, 0.0),   // rubber
    vec4(0.0, 1.0, 0.06, 0.0),   // glass
    vec4(0.0, 1.0, 0.2, 0.0));   // lamps
  const float SHEEN[14] = float[14](0.25, 0.7, 0.7, 0.35, 0.0, 0.55, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
`;

export type HideOptions = {
  /** animals: the surface comes from the instanced shader's fourth `flex` number */
  limbs?: boolean;
  /** extra vertex code: declarations, and what bends `objectNormal` and `transformed` */
  vertexHead?: string;
  bendNormal?: string;
  bendPosition?: string;
  uniforms?: Record<string, THREE.IUniform>;
  key?: string;
  /** lamps burn at this strength (0..1) */
  lamp?: THREE.IUniform<number>;
};

export function hideMaterial(params: THREE.MeshStandardMaterialParameters = {}, o: HideOptions = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, normalMap: reliefMap(), ...params });
  const lamp = o.lamp ?? { value: 0 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, o.uniforms ?? {}, { uLamp: lamp });
    s.vertexShader = `varying float vSurf; ${o.limbs ? '' : 'attribute float surface;'}\n${o.vertexHead ?? ''}\n${s.vertexShader}`
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n vSurf = ${o.limbs ? 'flex.w' : 'surface'};\n${o.bendNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.bendPosition ?? ''}`);
    s.fragmentShader = `varying float vSurf; uniform float uLamp;\n${TABLE}\n${s.fragmentShader}`
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        int surf = int(vSurf + 0.5); vec4 sf = SURF[surf];
        if (surf == 2) {
          // djellaba cloth: fine dark stripes down the length, filtered as they shrink
          float st = vNormalMapUv.x * 26.0, fw = fwidth(st);
          float line = smoothstep(0.32 + fw, 0.32 - fw, abs(fract(st) - 0.5)) ;
          diffuseColor.rgb *= mix(1.0, mix(0.66, 1.08, line), clamp(1.4 - fw * 1.6, 0.0, 1.0));
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        // broad patches (handled, greasy, dusty) and fine ones, from the same map read at two scales
        vec4 broad = texture2D(normalMap, vNormalMapUv * sf.y * 0.13 + 0.37);
        vec4 fine = texture2D(normalMap, vNormalMapUv * sf.y * 2.3);
        float patchy = (broad.b + broad.r - 1.0) * 1.4, grit = (fine.b + fine.a - 1.0);
        // edges are where blueing, paint and varnish wear through: found from how fast the surface turns
        float turns = length(fwidth(vNormal)) / max(length(fwidth(vViewPosition)), 1e-4);
        float worn = (surf == 7 || surf == 9 || surf == 10) ? clamp(smoothstep(110.0, 420.0, turns) + patchy * 0.5, 0.0, 1.0) * smoothstep(60.0, 200.0, turns) : 0.0;
        float roughnessFactor = sf.z + patchy * (surf == 7 ? 0.22 : 0.14);
        if (surf == 7) { diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 + patchy * 0.25), max(diffuseColor.rgb, vec3(0.42, 0.42, 0.43)), worn * 0.8); roughnessFactor = mix(roughnessFactor, 0.24, worn * 0.7); }
        else if (surf == 9) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.17, 0.15), worn * 0.7); }
        else if (surf == 10) { diffuseColor.rgb *= 1.0 + grit * 0.35 + patchy * 0.2; roughnessFactor = mix(roughnessFactor, 0.5, worn); }
        else if (surf == 5) { diffuseColor.rgb *= 1.0 + grit * 0.45 + patchy * 0.16; roughnessFactor += grit * 0.25; }
        else if (surf == 4) { diffuseColor.rgb *= 1.0 + patchy * 0.3; roughnessFactor -= max(0.0, patchy) * 0.3; }
        else if (surf == 8) { diffuseColor.rgb *= 1.0 + grit * 0.3; }
        roughnessFactor = clamp(roughnessFactor, 0.05, 1.0);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = surf == 7 ? 0.88 : surf == 9 ? 0.1 + worn * 0.5 : 0.0;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec4 rel = texture2D(normalMap, vNormalMapUv * sf.y) * 2.0 - 1.0;
        vec2 dn = (sf.w > 0.5 ? rel.ba : rel.rg) * sf.x * normalScale;
        normal = normalize(tbn * vec3(dn, 1.0));
        // the nap of wool and fur, and the thin edge of skin, catch the light at grazing angles
        float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5) * SHEEN[surf];
        diffuseColor.rgb *= surf == 0 ? mix(vec3(1.0), vec3(1.5, 0.95, 0.8), rim) : vec3(1.0 + rim);
        // relief also shades its own hollows
        diffuseColor.rgb *= 1.0 - 0.35 * min(1.0, length(dn));`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n if (surf == 13) totalEmissiveRadiance += vColor.rgb * uLamp * 3.0;');
  };
  m.customProgramCacheKey = () => `hide-${o.key ?? ''}${o.limbs ? '-limbs' : ''}`;
  return m;
}

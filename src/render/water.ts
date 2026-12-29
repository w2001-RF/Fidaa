/** The lake's swell, evaluated by the water's vertex and pixel shaders and by the reflection pass. */
export const WAVE_GLSL = /* glsl */ `
  float waveHeight(vec2 p, float t){
    float h = 0.0;
    h += 0.022 * sin(dot(p, vec2(0.82, 0.57)) * 0.9 + t * 1.1);
    h += 0.014 * sin(dot(p, vec2(-0.45, 0.89)) * 1.7 + t * 1.55);
    h += 0.008 * sin(dot(p, vec2(0.97, -0.26)) * 3.1 - t * 2.1);
    return h;
  }
  vec3 waveNormal(vec2 p, float t){
    vec2 g = vec2(0.82, 0.57) * 0.9 * 0.022 * cos(dot(p, vec2(0.82, 0.57)) * 0.9 + t * 1.1)
           + vec2(-0.45, 0.89) * 1.7 * 0.014 * cos(dot(p, vec2(-0.45, 0.89)) * 1.7 + t * 1.55)
           + vec2(0.97, -0.26) * 3.1 * 0.008 * cos(dot(p, vec2(0.97, -0.26)) * 3.1 - t * 2.1);
    // wind ripples too small to displace
    vec2 q = p * 5.3 + vec2(t * 0.9, -t * 0.6);
    g += 0.02 * vec2(cos(q.x + sin(q.y * 1.3) * 1.7), cos(q.y * 1.1 + sin(q.x * 0.9) * 1.9));
    g += 0.012 * vec2(cos(q.x * 2.7 - q.y * 1.9), cos(q.y * 2.9 + q.x * 1.6 + t));
    return normalize(vec3(-g.x, 1.0, -g.y));
  }`;

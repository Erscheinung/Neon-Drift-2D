// ============================================================
// SKY: painted air for every hour, clouds, stars and the real moon.
// The soft parts (gradient, cirrus, Milky Way) are drawn small a few times a
// second; the sharp parts (stars, sun, moon) are drawn on top at full size.
// ============================================================
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { nightAmount } from './daytime.mjs';

const c = (hex) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255];
// hour: horizon, middle, top, sun-side glow, glow amount, paint tint, clouds from crown to belly
const KEYS = [
  [0,    0x3f3a78, 0x232760, 0x0b1038, 0x5a4a92, .20, [1, 1, 1],          0x9c93cc, 0x6f68a8, 0x47427f, 0x2b295c],
  [4.6,  0x4c4384, 0x2a2c68, 0x10143f, 0x7a5490, .30, [1, 1, 1],          0xa294c8, 0x7468a6, 0x4b437f, 0x2f2b5e],
  [5.6,  0xe79a94, 0x8f6fa4, 0x34407f, 0xffa27c, .75, [.94, .80, .88],    0xffc9ae, 0xe79aa2, 0xa8779f, 0x6d5a90],
  [6.7,  0xffd2a0, 0xe9b7ae, 0x6f97c0, 0xffc36e, .80, [1.05, .97, .88],   0xfff0d2, 0xffcfa8, 0xe3a5a4, 0xa688b0],
  [9,    0xe6ecdf, 0xa9d2dc, 0x5fa3cc, 0xfff0c0, .30, [1.05, 1.05, 1.02], 0xfffbf0, 0xf6e3dc, 0xd0cfe0, 0xa3aecb],
  [13,   0xdcecE6, 0x93c9dc, 0x4a92c6, 0xfff6d8, .22, [1.06, 1.07, 1.05], 0xfffdf6, 0xf4e6e4, 0xccd2e4, 0x9cadcd],
  [16,   0xf3e3c6, 0xb5d0cf, 0x5f9bb9, 0xffe2a0, .40, [1.06, 1.03, .97],  0xfff6df, 0xf8dcc6, 0xd9bfc8, 0xa79fc0],
  [17.8, 0xf9c39a, 0xe8c8ae, 0x6e9ba0, 0xffc068, .80, [1.03, .95, .87],   0xffeac2, 0xffc79a, 0xe29d98, 0xa57a9c],
  [18.9, 0xf58a62, 0xd98c93, 0x5c6293, 0xff8a42, 1.0, [1.00, .84, .78],   0xffcf98, 0xf7996f, 0xc06f86, 0x75588f],
  [19.7, 0xc95f7c, 0x7c5495, 0x2c2f69, 0xff6f5a, .80, [.86, .68, .82],    0xf3a08e, 0xb96a8e, 0x774f8a, 0x45386f],
  [20.7, 0x4f427f, 0x2e2c69, 0x111540, 0x8a5088, .35, [1, 1, 1],          0xa294c8, 0x7468a6, 0x4b437f, 0x2f2b5e],
  [24,   0x3f3a78, 0x232760, 0x0b1038, 0x5a4a92, .20, [1, 1, 1],          0x9c93cc, 0x6f68a8, 0x47427f, 0x2b295c],
].map(([h, a, b, d, g, amt, tint, ...cl]) => [h, c(a), c(b), c(d), c(g), amt, tint, ...cl.map(c)]);

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const v3 = () => ({ value: new THREE.Vector3() });
export const air = { uHorizon: v3(), uMid: v3(), uTop: v3(), uGlowCol: v3(), uGlow: { value: 0 }, uTint: v3(), uC0: v3(), uC1: v3(), uC2: v3(), uC3: v3(), uSun: { value: new THREE.Vector2() }, uMoon: { value: new THREE.Vector2() }, uPhase: { value: .5 }, uStars: { value: 0 }, ceiling: 2 };   // ceiling: highest the sun or moon may stand, so the title keeps clear sky
const slots = [null, air.uHorizon, air.uMid, air.uTop, air.uGlowCol, air.uGlow, air.uTint, air.uC0, air.uC1, air.uC2, air.uC3];

export function setHour(hour, aspect) {
  const h = ((hour % 24) + 24) % 24; let i = 0; while (KEYS[i + 1][0] <= h && i < KEYS.length - 2) i++;
  const A = KEYS[i], B = KEYS[i + 1], t = clamp((h - A[0]) / (B[0] - A[0]));
  for (let k = 1; k < slots.length; k++) {
    if (typeof A[k] === 'number') slots[k].value = A[k] + (B[k] - A[k]) * t;
    else slots[k].value.set(A[k][0] + (B[k][0] - A[k][0]) * t, A[k][1] + (B[k][1] - A[k][1]) * t, A[k][2] + (B[k][2] - A[k][2]) * t);
  }
  const night = nightAmount(h), up = Math.sin(clamp((h - 5.9) / 13.3, -.2, 1.2) * Math.PI);
  air.uSun.value.set(aspect * (-.62 + 1.08 * clamp((h - 5.9) / 13.3)), -.12 + up * .84);   // rises left, sets right
  const m = h > 12 ? h - 24 : h;                                                             // -4 .. 5 through the night
  air.uMoon.value.set(aspect * (.46 - .05 * (m + 3)), -.9 + 1.44 * clamp(night * 1.15 - .1) - .012 * m * m);
  air.uSun.value.y = Math.min(air.uSun.value.y, air.ceiling); air.uMoon.value.y = Math.min(air.uMoon.value.y, air.ceiling);
  air.uStars.value = clamp((night - .45) / .55); return night;
}

const NOISE = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.3, 5.1); a *= .5; } return v; }`;
const PLAIN = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2., 0., 1.); }`;

const SOFT = `${NOISE}
  varying vec2 vUv; uniform vec3 uHorizon, uMid, uTop, uGlowCol, uC0, uC1; uniform float uGlow, uStars, uTime, uAspect, uDrift; uniform vec2 uSun, uMoon;
  void main() {
    vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.);
    float brush = fbm(p * vec2(1.1, 3.4) + 7.) - .47, y = vUv.y + brush * .13;
    vec3 c = mix(uHorizon, uMid, smoothstep(.20, .58, y)); c = mix(c, uTop, smoothstep(.48, 1.02, y));
    // low sun warms only its own side of the sky; the far side stays cool
    vec2 s = p - uSun; float side = exp(-s.x * s.x * .55), low = 1. - smoothstep(.18, .78, y);
    c = mix(c, uGlowCol, clamp(side * low * uGlow * .62 + exp(-length(s) * 2.6) * uGlow * .55, 0., .92));
    c += vec3(.42, .38, .72) * exp(-length(p - uMoon) * 2.2) * .42 * uStars;
    // high cirrus, combed along the wind
    vec2 q = vec2(p.x + uDrift * .02 + uTime * .004, p.y); float bend = fbm(q * 1.1 + 3.);
    float comb = fbm(vec2(q.x * 1.25 + bend, (q.y - q.x * .16) * 7. + bend * 3.4)), patch_ = smoothstep(.42, .66, fbm(q * vec2(.75, 1.3) + 9.));
    float cir = smoothstep(.45, .74, comb) * patch_ * smoothstep(.42, .72, vUv.y);
    c = mix(c, mix(uC1, uC0, clamp(side + .25, 0., 1.)), cir * mix(.62, .20, uStars));
    // the Milky Way, leaning across a clear night
    vec2 mw = mat2(.86, .51, -.51, .86) * (p - vec2(-.35, .52)); float band = exp(-mw.y * mw.y * 13.), dust = smoothstep(.46, .72, fbm(mw * vec2(2.2, 5.) + 11.));
    c += mix(vec3(.34, .32, .62), vec3(.60, .50, .66), fbm(mw * 3.)) * band * (.25 + .75 * fbm(mw * vec2(2.6, 6.))) * (1. - dust * .75) * uStars * .42 * smoothstep(.36, .62, vUv.y);
    gl_FragColor = vec4(c, 1.);
  }`;

const SHARP = (GRADE) => `${GRADE} ${NOISE}
  varying vec2 vUv, vP; uniform sampler2D soft; uniform vec2 uSun, uMoon; uniform float uPhase, uStars, uGlow, uDrift, uShoot; uniform vec3 uGlowCol; uniform vec2 uShootAt;
  float disc(vec2 p, vec2 q, float r) { return smoothstep(r + .004, r - .004, distance(p, q)); }
  vec3 starLayer(vec2 p, float n, float share, float size, float seed) {
    vec2 g = p * n, id = floor(g); float h = hash(id + seed); if (h < 1. - share) return vec3(0.);
    float r = hash(id + seed + 7.), k = hash(id + seed + 21.);
    vec2 o = fract(g) - .5 - (vec2(r, k) - .5) * .7; float d = length(o), big = pow(r, 5.);
    float twinkle = .62 + .38 * pow(.5 + .5 * sin(uTime * (.6 + r * 1.9) + k * 40.), 3.);
    float s = smoothstep(size * (.5 + big * 1.3), 0., d) + big * .55 * (smoothstep(.02, 0., abs(o.x)) * smoothstep(.24, 0., abs(o.y)) + smoothstep(.02, 0., abs(o.y)) * smoothstep(.24, 0., abs(o.x)));
    vec3 tint = k < .18 ? vec3(1., .80, .62) : k < .40 ? vec3(.74, .84, 1.) : k < .5 ? vec3(1., .74, .82) : vec3(1., .98, .92);
    return tint * s * twinkle * (.45 + .55 * r);
  }
  void main() {
    vec3 c = texture2D(soft, vUv).rgb; vec2 p = vP, sky = p + vec2(uDrift * .0035, 0.);
    float R = min(.20, uAspect * .19), grain = noise(p * 26.) * .5 + noise(p * 70.) * .5, md = distance(p, uMoon);
    float open = uStars * smoothstep(.30, .66, vUv.y) * smoothstep(R, R + .10, md);
    if (open > .01) c += (starLayer(sky, 26., .30, .075, 0.) * .75 + starLayer(sky, 13., .22, .060, 40.) * 1.05 + starLayer(sky, 6., .16, .034, 90.) * 1.25) * open;
    // a rare shooting star, and one for every top-tier chain
    if (uShoot > 0. && uShoot < 1.) { vec2 dir = normalize(vec2(-1., -.42)), h = uShootAt * vec2(uAspect, 1.) + dir * uShoot * 1.5, q = p - h; float along = dot(q, -dir), off = abs(dot(q, vec2(-dir.y, dir.x)));
      c += vec3(1., .93, .80) * smoothstep(.007, .0, off) * smoothstep(.42, 0., along) * step(0., along) * sin(uShoot * 3.14159) * uStars * 1.3; }
    float sd = distance(p, uSun), sun = 1. - smoothstep(.75, .95, uStars * 2.);
    c = mix(c, vec3(1., .93, .74) - grain * .045, disc(p, uSun, R * .92) * sun); c += uGlowCol * exp(-max(sd - R * .92, 0.) * 9.) * .20 * sun;
    // the moon as it is tonight: lit from the side the real phase gives
    if (uStars > .001 && md < R + .01) {
      vec2 q = (p - uMoon) / R; vec3 n = vec3(q, sqrt(max(0., 1. - dot(q, q)))); float a = uPhase * 6.28318;
      float litM = smoothstep(-.10, .13, dot(n, vec3(sin(a), .10, -cos(a))));
      float sea = smoothstep(.46, .66, fbm(q * 1.7 + 4.)) * .10 + smoothstep(.50, .62, fbm(mat2(.8, .6, -.6, .8) * q * 3.4 + 9.)) * .05 + grain * .05;
      vec3 m = mix(vec3(.20, .19, .42) - sea * .5, vec3(1., .935, .79) - sea, litM); c = mix(c, m, disc(p, uMoon, R));
    }
    c += waveBand(p) * vec3(.55, .30, .20) * .26 * uNight + (hash(gl_FragCoord.xy + fract(uTime)) - .5) * .014 + (grain - .5) * .018;
    gl_FragColor = vec4(c, 1.);
  }`;

export function createSky(world, GRADE, VERT) {
  const target = new THREE.WebGLRenderTarget(384, 256, { depthBuffer: false }), drift = { value: 0 }, u = { ...world, ...air, uDrift: drift };
  const softScene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
  const softMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: SOFT, uniforms: u, depthTest: false, depthWrite: false })); softMesh.frustumCulled = false; softScene.add(softMesh);
  const shoot = { value: 2 }, at = { value: new THREE.Vector2() };
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: SHARP(GRADE), depthTest: false, depthWrite: false, uniforms: { ...u, soft: { value: target.texture }, uShoot: shoot, uShootAt: at, uRect: { value: new THREE.Vector4(0, 0, 1, 1) } } });
  let since = 9, next = 7;
  return {
    material,
    shoot() { if (shoot.value > 1) { shoot.value = .001; at.value.set(.2 + Math.random() * .7, .55 + Math.random() * .4); } },
    redraw() { since = 9; },
    update(dt, scroll) { since += dt; drift.value = scroll; if (shoot.value <= 1) shoot.value += dt * 1.15; next -= dt; if (next < 0) { next = 9 + Math.random() * 14; if (air.uStars.value > .8) this.shoot(); } },
    render(renderer) { if (since < .12) return; since = 0; const old = renderer.getRenderTarget(); renderer.setRenderTarget(target); renderer.render(softScene, cam); renderer.setRenderTarget(old); },
  };
}

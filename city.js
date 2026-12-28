// ============================================================
// PAPER CITY: the painted town behind the ride.
// ------------------------------------------------------------
// Every building is one dusk painting. Shaders turn it into dusk, a dark
// midnight town, or a lit one, from the same pixels. The light map holds
//   R = window glow, G = one switch value per window, B = halo.
// city.update() takes the ride's distance and chain energy; city.wave()
// sends light outward from a Perfect landing.
// ============================================================
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { air, createSky, setHour } from './sky.js';
import { moonPhase, nightAmount } from './daytime.mjs';

const H = 10;                       // the view is always 10 units tall
const rand = (seed) => { let s = seed | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// Shared by the city and the rooftops, so both change light together.
export const world = {
  uTime: { value: 0 }, uNight: { value: 0 }, uEnergy: { value: 0 },
  uWave: { value: new THREE.Vector4(0, 0, -99, 0) },   // x, y, radius, strength (clip space, aspect-corrected)
  uAspect: { value: 1.6 }, uTint: air.uTint, uHorizon: air.uHorizon,
};

export const GRADE = `
  uniform float uTime, uNight, uEnergy, uAspect; uniform vec4 uWave; uniform vec3 uTint;
  float lum(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
  // Moonlit paint: cool the shadows, keep ink dark and roof edges pale.
  vec3 moonlit(vec3 c) {
    float l = lum(c);
    vec3 n = mix(vec3(l), c, .62);
    n = n * n * .55 + n * .45;
    return n * vec3(.40, .37, .74) * (.62 + .85 * l) + vec3(.022, .018, .062);
  }
  vec3 duskGrade(vec3 c) { return c * uTint + vec3(.02, .010, .014); }
  // Warm band that travels outward with a Perfect landing.
  float waveBand(vec2 p) { float d = distance(p, uWave.xy) - uWave.z; return uWave.w * exp(-d * d * 26.0); }
  // How far one window has been switched on. It stutters once like a real tube.
  float windowOn(float sw, float lit) {
    float t = clamp((lit * 1.12 - sw) / .10, 0., 1.);
    float stutter = step(.02, t) * step(t, .55) * step(.5, fract(uTime * 11. + sw * 37.));
    return max(smoothstep(.35, 1., t), stutter * .55);
  }
  vec3 relight(vec4 art, vec3 light, float lit, vec2 p, out float halo) {
    float on = windowOn(light.g, lit);
    float breathe = .94 + .06 * sin(uTime * 1.7 + light.g * 40.);
    vec3 paint = mix(duskGrade(art.rgb), moonlit(art.rgb), uNight);
    vec3 glass = mix(art.rgb * vec3(.52, .55, .62), vec3(.045, .042, .105) + lum(art.rgb) * .05, uNight);
    vec3 glow = art.rgb * mix(vec3(1.02, 1., .96), vec3(1.16, 1.0, .74), uNight) * breathe;
    vec3 c = mix(paint, mix(glass, glow, on), light.r);
    halo = light.b * smoothstep(light.g * .5, 1., lit) * breathe;
    vec3 spill = vec3(1., .56, .22) * halo * mix(.12, .85, uNight);
    c += spill * (.35 + art.rgb);
    c += waveBand(p) * vec3(1., .62, .34) * (.10 + .5 * lum(art.rgb)) * mix(.5, 1., uNight);
    return c;
  }`;

const VERT = `varying vec2 vUv; varying vec2 vP; varying float vY; uniform vec4 uRect; uniform float uAspect;
  void main() { vUv = mix(uRect.xy, uRect.zw, uv); vY = uv.y; vec4 q = projectionMatrix * modelViewMatrix * vec4(position, 1.); vP = q.xy / q.w * vec2(uAspect, 1.); gl_Position = q; }`;

export function loadTexture(url, linear = false) {
  return new Promise((ok, fail) => new THREE.TextureLoader().load(url, (t) => {
    t.colorSpace = THREE.NoColorSpace;       // art is graded in display space on purpose
    t.premultiplyAlpha = false; t.anisotropy = 4;
    t.generateMipmaps = !linear; t.minFilter = linear ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
    ok(t);
  }, undefined, () => fail(new Error('Could not load ' + url))));
}

const PREMULT = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };

export function paintedMaterial(map, light, extra = {}) {
  return new THREE.ShaderMaterial({
    ...PREMULT, vertexShader: VERT,
    uniforms: { ...world, map: { value: map }, lightMap: { value: light }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uLit: { value: 1 }, uFog: { value: 0 }, uFoot: { value: 0 }, uAlpha: { value: 1 }, ...extra },
    fragmentShader: `${GRADE}
      uniform sampler2D map, lightMap; uniform vec3 uHorizon; uniform float uLit, uFog, uFoot, uAlpha; varying vec2 vUv, vP; varying float vY;
      void main() {
        vec4 art = texture2D(map, vUv); vec3 li = texture2D(lightMap, vUv).rgb; float halo;
        vec3 c = relight(art, li, uLit, vP, halo);
        vec3 fog = mix(uHorizon * .94, vec3(.245, .215, .47), uNight);
        float f = clamp(uFog + uFoot * smoothstep(.62, .0, vY), 0., 1.);
        c = mix(c, fog, f * (1. - .55 * li.r * windowOn(li.g, uLit)));
        vec3 air = vec3(1., .52, .24) * halo * (1. - art.a) * mix(.05, .42, uNight) * (1. - f * .6);
        gl_FragColor = vec4((c * art.a + air) * uAlpha, art.a * uAlpha);
      }`,
  });
}

// Clouds keep the painting's own forms but take four colours from the hour,
// billow slowly, and catch a lit rim on the side of the sun or moon.
const CLOUD = `${GRADE}
  uniform sampler2D map; uniform float uAlpha, uDark, uSeed, uStars; uniform vec3 uC0, uC1, uC2, uC3, uHorizon, uGlowCol; uniform vec2 uSun, uMoon; uniform vec4 uRect; varying vec2 vUv, vP;
  float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec2 size = uRect.zw - uRect.xy, k = (vUv - uRect.xy) / size, b = k * vec2(5., 2.4) + uSeed + vec2(uTime * .020, -uTime * .013);
    vec2 uv = clamp(vUv + (vec2(n2(b), n2(b + 5.2)) - .5) * size * vec2(.022, .060) * (.35 + .65 * k.y), uRect.xy, uRect.zw);
    vec4 a = texture2D(map, uv); if (a.a < .004) discard;
    vec2 to = mix(uSun, uMoon, uStars) - vP, dir = normalize(to + .0001); float near = exp(-dot(to, to) * .55);
    float edge = clamp(a.a - texture2D(map, uv + dir * size * vec2(.012, .034)).a, 0., 1.);
    float form = clamp((lum(a.rgb) - .56) / .36, 0., 1.) + (near - .35) * .16;
    vec3 c = mix(uC3, uC2, smoothstep(.02, .34, form)); c = mix(c, uC1, smoothstep(.30, .62, form)); c = mix(c, uC0, smoothstep(.58, .94, form));
    c *= 1. - uDark * mix(.35, 1., uNight) * (1. - near * .5);
    c = mix(c, uHorizon, smoothstep(.38, .02, k.y) * .42);
    c += mix(uGlowCol * .75, vec3(.80, .74, .92), uStars) * smoothstep(.10, .95, edge) * (.10 + .55 * near);
    c += waveBand(vP) * vec3(1., .55, .32) * .30 * uNight + vec3(1., .5, .25) * uEnergy * uNight * .05;
    float al = a.a * uAlpha * smoothstep(0., .16, k.y); gl_FragColor = vec4(c * al, al);
  }`;

const FOLK = `${GRADE}
  uniform sampler2D map; uniform float uAlpha; varying vec2 vUv, vP;
  void main() { vec4 a = texture2D(map, vUv); vec3 c = mix(duskGrade(a.rgb), a.rgb * vec3(.98, .80, .66), uNight); gl_FragColor = vec4(c * a.a * uAlpha, a.a * uAlpha); }`;

export async function createCity(base = './assets/city/') {
  const names = ['town', 'town2', 'far', 'clouds', 'folk'];
  const [atlas, ...tex] = await Promise.all([
    fetch(base + 'atlas.json').then((r) => { if (!r.ok) throw new Error('Could not load atlas.json'); return r.json(); }),
    ...names.map((n) => loadTexture(`${base}${n}.webp`)),
    ...['town', 'town2', 'far'].map((n) => loadTexture(`${base}${n}-light.webp`, true)),
  ]);
  const T = Object.fromEntries(names.map((n, i) => [n, tex[i]]));
  const L = { town: tex[5], town2: tex[6], far: tex[7] };
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-8, 8, H / 2, -H / 2, -10, 10), quad = new THREE.PlaneGeometry(1, 1);
  const rectOf = (n, b) => { const [w, h] = atlas[n].size; return new THREE.Vector4(b[0] / w, 1 - b[3] / h, b[2] / w, 1 - b[1] / h); };
  const add = (mat, order) => { const m = new THREE.Mesh(quad, mat); m.renderOrder = order; m.frustumCulled = false; scene.add(m); return m; };
  const flat = (frag, map, extra = {}) => new THREE.ShaderMaterial({ ...PREMULT, vertexShader: VERT, fragmentShader: frag, uniforms: { ...world, map: { value: map }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uAlpha: { value: 1 }, ...extra } });

  const heaven = createSky(world, GRADE, VERT); const sky = add(heaven.material, 0);
  // Valley mist hides where the far streets end, whatever the hour.
  const mist = add(flat(`${GRADE} uniform vec3 uC1, uC2, uHorizon; varying vec2 vUv, vP; void main() { float a = smoothstep(1., .42, vUv.y); vec3 c = mix(mix(uC2, uC1, .45), uHorizon, smoothstep(.45, 1., vUv.y) * .6); c += waveBand(vP) * vec3(1., .55, .32) * .2 * uNight; gl_FragColor = vec4(c * a, a); }`, null, { ...air }), 7);
  let W = 16, portrait = false;

  // Clouds: [box, height, y, speed, alpha, dark, order]
  // cloud sheet rows measured from the painting: top cumulus, wisps, banks
  const boxes = [[112, 30, 990, 330], [1175, 68, 2085, 318], [180, 372, 860, 480], [1255, 355, 2055, 482], [5, 505, 1070, 662], [1098, 530, 2165, 662]];
  const cloud = (b, h, y, speed, alpha, dark, order, at) => { const m = add(flat(CLOUD, T.clouds, { ...air, uAlpha: { value: alpha }, uDark: { value: dark }, uSeed: { value: at * 9 } }), order); m.material.uniforms.uRect.value = rectOf('clouds', b); return { m, h, w: h * (b[2] - b[0]) / (b[3] - b[1]), y, speed, at, drift: 0 }; };
  const clouds = [
    cloud(boxes[0], 2.3, 1.6, .012, .9, .1, 2, .1), cloud(boxes[1], 1.95, 2.6, .018, .8, .1, 2, .62), cloud(boxes[2], .75, 3.7, .008, .7, 0, 1, .35), cloud(boxes[3], .8, 3.2, .010, .7, 0, 1, .9),
    ...[0, 1, 2].map((i) => cloud(boxes[4 + i % 2], 2.5, -2.4, .10, .82, .28, 6, i / 3)),
    ...[0, 1, 2].map((i) => cloud(boxes[5 - i % 2], 3.0, -3.9, .24, .96, .12, 12, i / 3)),
    ...[0, 1, 2].map((i) => cloud(boxes[4 + i % 2], 2.9, -4.75, .50, 1, .34, 14, i / 3 + .15)),
  ];

  const far = [0, 1, 2].map(() => { const m = add(paintedMaterial(T.far, L.far), 3); m.material.uniforms.uRect.value = rectOf('far', atlas.far.boxes[0]); m.material.uniforms.uFog.value = .34; m.material.uniforms.uFoot.value = .5; return m; });

  // Two rows of landmarks. Each row shuffles all ten before any repeats.
  const LANDMARKS = ['town', 'town2'].flatMap((n) => atlas[n].boxes.map((b) => ({ n, b, r: rectOf(n, b), w: b[2] - b[0], h: b[3] - b[1] })));
  function row({ count, unit, y, speed, fog, foot, order, gap, seed }) {
    const r = rand(seed); let bag = [], edge = -14; const items = [];
    const deal = () => { if (!bag.length) bag = LANDMARKS.map((_, i) => i).sort(() => r() - .5); return LANDMARKS[bag.pop()]; };
    const place = (it) => { const l = deal(); it.l = l; const s = unit * (.92 + r() * .2); it.w = l.w * s; it.h = l.h * s; it.flip = false; it.x = edge + gap[0] + r() * (gap[1] - gap[0]); edge = it.x + it.w; it.dy = (r() - .5) * .8; it.wait = -1; it.out = false; it.goal = it.lit = base0(); const u = it.m.material.uniforms; u.map.value = T[l.n]; u.lightMap.value = L[l.n]; u.uRect.value = l.r; };
    const base0 = () => world.uNight.value > .5 ? clamp(.10 + r() * .14 + world.uEnergy.value * .85) : 1;
    for (let i = 0; i < count; i++) { const it = { m: add(paintedMaterial(T.town, L.town), order), seen: false }; it.m.material.uniforms.uFog.value = fog; it.m.material.uniforms.uFoot.value = foot; place(it); it.seen = true; items.push(it); }
    return { items, y, speed, place, reset() { edge = -14; bag = []; for (const it of items) { it.seen = false; place(it); it.seen = true; } } };
  }
  const rows = [row({ count: 9, unit: .0056, y: -3.6, speed: .085, fog: .40, foot: .60, order: 5, gap: [.2, 1.3], seed: 11 }), row({ count: 8, unit: .0092, y: -5.0, speed: .20, fog: .17, foot: .50, order: 8, gap: [.7, 3.4], seed: 42 })];

  // Neighbours lean out of near buildings once those are lit.
  const folk = Array.from({ length: 4 }, (_, i) => { const m = add(flat(FOLK, T.folk, { uAlpha: { value: 0 } }), 9); return { m, who: i, on: 0, host: null }; });
  // window centres (fractions of the landmark box) wide enough for a neighbour
  const SILLS = { town: [[.72, .485], null, [.62, .345], [.30, .59], [.72, .815]], town2: [null, null, [.5, .50], [.18, .39], null] };
  let nextFolk = 0;
  const cheer = (it) => {
    const i = atlas[it.l.n].boxes.indexOf(it.l.b), s = SILLS[it.l.n][i]; if (!s || folk.some((f) => f.host === it)) return;
    const f = folk.find((q) => !q.host); if (!f) return; f.host = it; f.sill = s; f.who = nextFolk++ % 8; f.on = 0; f.t = 0;
  };

  let waveAge = 9, night = 0, last = 0;
  const wrap = (v, n) => ((v % n) + n) % n;
  return {
    scene, camera, atlas,
    resize(w, h) {
      // The street stays anchored to the bottom; tall phones see more sky, not bigger houses.
      const tall = Math.max(H, Math.min(15, 7.4 * h / w)); W = tall * w / h; portrait = W < H; camera.left = -W / 2; camera.right = W / 2; camera.top = tall - H / 2; camera.updateProjectionMatrix(); heaven.redraw(); sky.scale.set(W, tall, 1); sky.position.y = tall / 2 - H / 2; mist.scale.set(W, 2.7, 1); mist.position.set(0, -3.65, 0); world.uAspect.value = w / h; },
    reset(hour = 18) { night = nightAmount(hour); world.uNight.value = night; world.uEnergy.value = 0; air.uPhase.value = moonPhase(); waveAge = 9; world.uWave.value.w = 0; last = 0; heaven.redraw(); for (const r of rows) r.reset(); for (const f of folk) f.host = null; },
    // Light rolls out from a landing. power 0..1; screen position in clip space.
    wave(x, y, power) {
      waveAge = 0; world.uWave.value.set(x * world.uAspect.value, y, 0, .5 + .5 * power); const cx = x * W / 2;
      for (const r of rows) for (const it of r.items) { const d = Math.abs(it.m.position.x - cx); if (d < W * (.35 + .75 * power)) { it.wait = d / 13; it.out = false; it.goal = clamp(Math.max(it.goal, .35) + .30 + .45 * power); } }
    },
    night() { return night; }, time() { return world.uTime.value; },
    // Keep the sun and moon below the title; null lets them climb to where the hour puts them.
    clearTitle(bottom, dt) { const R = Math.min(.20, world.uAspect.value * .19); if (bottom == null) air.ceiling = Math.min(2, air.ceiling + dt * .35 * (.2 + Math.abs(air.ceiling))); else air.ceiling = 1 - 2 * bottom - R - .07; },
    shoot() { heaven.shoot(); },
    // Call before drawing `scene`: refreshes the small soft-sky picture.
    prepare(renderer) { heaven.render(renderer); },
    dim() { for (const r of rows) for (const it of r.items) it.goal = Math.max(.12, it.goal - .22); },
    update(dt, { distance, hour, energy, cameraY = 0 }) {
      world.uTime.value += dt; last = distance; const s = distance;
      const before = night; night = setHour(hour, world.uAspect.value); world.uNight.value = night; world.uEnergy.value += (energy - world.uEnergy.value) * Math.min(1, dt * 2);
      // The power goes out, building by building, as dusk turns to night.
      if (before < .55 && night >= .55) for (const r of rows) for (const it of r.items) { it.wait = .2 + Math.random() * 1.6; it.goal = .08 + Math.random() * .12; it.out = true; }
      // Morning: everyone is up, so the lamps come back on by themselves.
      if (before >= .4 && night < .4) for (const r of rows) for (const it of r.items) { it.wait = Math.random() * 2; it.goal = 1; it.out = true; }
      waveAge += dt; const wv = world.uWave.value; wv.z = waveAge * 2.6; if (waveAge > .25) wv.w *= Math.exp(-dt * 1.9);
      heaven.update(dt, s); const lift = clamp(-cameraY * .10, -.7, .05);   // never high enough to show where the houses end
      for (const c of clouds) { c.drift += dt * (.05 + c.speed * .3); const span = Math.max(W + c.w, c.speed > .05 ? c.w * 2.6 : W + c.w * 1.3), big = portrait && c.speed > .05 ? 1.1 : 1; c.m.scale.set(c.w * big, c.h * big, 1); c.m.position.set(W / 2 + c.w / 2 - wrap(s * c.speed + c.drift + c.at * span, span), c.y + lift * (.3 + c.speed * 2), 0); }
      const fw = 19.5, fh = fw * 360 / 2172; far.forEach((m, i) => { m.scale.set(fw, fh, 1); m.position.set(-W / 2 + fw / 2 + i * fw - wrap(s * .035, fw), -1.35 + lift * .4, 0); m.material.uniforms.uLit.value = night < .55 ? 1 : .35 + energy * .65; });
      for (const r of rows) for (const it of r.items) {
        let x = it.x - s * r.speed; if (x + it.w < -W / 2 - 2 - 0) { r.place(it); x = it.x - s * r.speed; }
        if (it.wait >= 0) { it.wait -= dt; if (it.wait < 0) { if (r === rows[1] && !it.out && it.goal > .6) cheer(it); it.out = false; } }
        const to = it.wait >= 0 ? it.lit : it.goal; it.lit += (to - it.lit) * Math.min(1, dt * 2.6);
        it.m.visible = x < W / 2 + 1; it.m.scale.set(it.w, it.h, 1); it.m.position.set(x + it.w / 2, r.y + it.h / 2 + it.dy + lift * (r === rows[1] ? 1.5 : .8), 0); it.m.material.uniforms.uLit.value = it.lit;
      }
      for (const f of folk) {
        if (!f.host) { f.m.visible = false; continue; } const it = f.host, a = it.m.position; f.t += dt;
        f.on += ((f.t < 6 ? 1 : 0) - f.on) * Math.min(1, dt * 9); if (f.t > 6.6 || !it.m.visible || a.x + it.w / 2 < -W / 2) { f.host = null; f.m.visible = false; continue; }
        const waving = f.t > .45 && f.t % .62 < .38 ? 1 : 0, col = (f.who % 2) * 2 + waving, rw = f.who >> 1, z = .74, pop = f.on * (1 + .12 * Math.sin(Math.min(1, f.t * 3) * Math.PI));
        f.m.visible = true; f.m.material.uniforms.uRect.value.set(col / 4, 1 - (rw + .985) / 4, (col + 1) / 4, 1 - rw / 4); f.m.material.uniforms.uAlpha.value = clamp(f.on * 1.4);
        f.m.scale.set(z, z * pop, 1); f.m.position.set(a.x - it.w / 2 + f.sill[0] * it.w, a.y + it.h / 2 - f.sill[1] * it.h + z * pop / 2 - .22, 0);
      }
    },
  };
}

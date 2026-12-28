// ============================================================
// WONDERS: things to do between the roofs. Sky lanterns to bounce from, lamp
// wires to grind, the festival koi, upgrade badges, and the long way down.
// Drawing only; where they are and what they do lives in game.js.
// ============================================================
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { GRADE, loadTexture, world } from './city.js';

const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const quad = new THREE.PlaneGeometry(1, 1);
const PREMULT = { transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const VERT = `varying vec2 vUv, vQ, vP; uniform vec4 uRect; uniform float uAspect; void main() { vQ = uv - .5; vUv = mix(uRect.xy, uRect.zw, uv); vec4 q = projectionMatrix * modelViewMatrix * vec4(position, 1.); vP = q.xy / q.w * vec2(uAspect, 1.); gl_Position = q; }`;
const PAINT = `${GRADE} uniform sampler2D map; uniform float uGlow, uAlpha; varying vec2 vUv, vQ, vP; void main() { vec4 a = texture2D(map, vUv); vec3 c = mix(duskGrade(a.rgb), mix(moonlit(a.rgb), a.rgb, uGlow), uNight); float k = a.a * uAlpha; gl_FragColor = vec4(c * k, k); }`;
// Halo plus a ring that closes on the lantern as the moment to tap arrives.
const RING = `uniform float uClose, uNear, uAlpha; varying vec2 vUv, vQ, vP; void main() { float r = length(vQ) * 2., R = mix(.36, .96, uClose), w = mix(.012, .03, uNear);
  float line = smoothstep(w * 1.8, w * .6, abs(r - R)) * smoothstep(1.02, .9, uClose), halo = exp(-r * r * 7.) * (.42 + .5 * uNear) * smoothstep(1., .7, r); vec3 c = vec3(1., .74, .30) * halo + mix(vec3(1., .86, .55), vec3(1.), uNear) * line * (.5 + .5 * uNear); gl_FragColor = vec4(c, halo * .15 + line * .4) * uAlpha; }`;
// A sagging cable of festival lamps. The rider's sparks come from courier.js.
const WIRE = `uniform float uTime, uWidth, uSag, uHot, uAt; uniform vec2 uSize; varying vec2 vUv, vQ, vP;
  float h(float n) { return fract(sin(n * 12.9898) * 43758.5); }
  void main() { float x = vQ.x * uSize.x + uWidth * .5, y = (vQ.y - .5) * uSize.y + .5, u = clamp(x / uWidth, 0., 1.), cy = -uSag * 4. * u * (1. - u), d = abs(y - cy), in_ = step(0., x) * step(x, uWidth);
    float core = smoothstep(.055, .03, d) * in_, glow = exp(-d * 9.) * in_, ride = exp(-abs(x - uAt) * 1.1) * uHot, run = .5 + .5 * sin(x * 2.6 - uTime * 5.);
    vec3 tint = mix(vec3(1., .30, .62), vec3(.20, .95, 1.), smoothstep(.1, .9, u)), hot = vec3(1., .86, .5); vec3 c = mix(tint, vec3(1.), .55) * core + tint * glow * (.55 + .25 * run) + hot * (core + glow) * ride * 1.4;
    float k = floor(x / .62), bx = (k + .5) * .62, bu = clamp(bx / uWidth, 0., 1.), by = -uSag * 4. * bu * (1. - bu) - .20; vec2 p = vec2(x - bx, y - by); float b = length(p * vec2(1.15, .9)), on = step(.0, bx) * step(bx, uWidth);
    vec3 lamp = h(k) < .33 ? vec3(1., .78, .30) : h(k) < .66 ? vec3(1., .38, .52) : vec3(.45, 1., .80); float bulb = smoothstep(.095, .07, b) * on, air = exp(-b * 11.) * on, cord = smoothstep(.014, .006, abs(p.x)) * step(0., p.y) * step(y, cy) * on;
    c = mix(c, vec3(.12, .06, .14), cord * .9); c = mix(c, mix(lamp, vec3(1.), smoothstep(.07, .0, b) * .75), bulb) + lamp * air * (.5 + .3 * sin(uTime * 3. + k * 1.7));
    float a = clamp(core + bulb + cord * .9 + glow * .18 + air * .12, 0., 1.); gl_FragColor = vec4(c, a); }`;
// Seven bamboo hoops of paper, so the body bends along its length but the back stays rideable.
export const koiWave = (x, t) => Math.sin(x * .8 - t * 2.6) * .10;
const KOI_V = `varying vec2 vUv, vQ, vP; uniform float uTime, uAspect, uFlex; uniform vec4 uRect; void main() { vQ = uv - .5; vUv = uv; vec3 p = position; float wx = (modelMatrix * vec4(p, 1.)).x, tail = pow(clamp(.5 - uv.x, 0., 1.) * 2., 2.); float local = p.x * length(modelMatrix[0].xyz);
  vec4 w = modelMatrix * vec4(p, 1.); w.y += sin((local - uFlex) * .8 - uTime * 2.6) * .10 + tail * sin(uTime * 3.4) * .45 * (p.y + .2); vec4 q = projectionMatrix * viewMatrix * w; vP = q.xy / q.w * vec2(uAspect, 1.); gl_Position = q; }`;
const KOI_F = `${GRADE} uniform sampler2D map; uniform float uAlpha, uRide; varying vec2 vUv, vQ, vP; void main() { vec4 a = texture2D(map, vUv); float warm = smoothstep(.62, .95, a.r) * smoothstep(.2, .5, a.r - a.b); vec3 lit = a.rgb * (1.04 + .16 * uRide); vec3 c = mix(duskGrade(a.rgb), mix(moonlit(a.rgb), lit, .62 + .3 * warm + .1 * uRide), uNight);
  float sheen = smoothstep(.10, .0, abs(fract(vUv.x * .7 - uTime * .22) - .5)) * (.10 + .22 * uRide); c += vec3(1., .82, .5) * sheen * a.a; gl_FragColor = vec4(c * a.a, a.a) * uAlpha; }`;

export async function createWonders(scene, atlas, base = './assets/city/') {
  const [sheet, koiMap, fallMap] = await Promise.all([loadTexture(base + 'wonders.webp'), loadTexture(base + 'koi.webp'), loadTexture(base + 'fall.webp')]);
  const mat = (frag, extra, vert = VERT) => new THREE.ShaderMaterial({ ...PREMULT, vertexShader: vert, fragmentShader: frag, uniforms: { ...world, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uAlpha: { value: 1 }, ...extra } });
  const mesh = (m, order, geo = quad) => { const o = new THREE.Mesh(geo, m); o.renderOrder = order; o.frustumCulled = false; return o; };
  const cell = (m, i, cols, rows) => { const c = i % cols, r = Math.floor(i / cols); m.material.uniforms.uRect.value.set(c / cols, 1 - (r + 1) / rows, (c + 1) / cols, 1 - r / rows); };
  const paint = (map, order, glow) => mesh(mat(PAINT, { map: { value: map }, uGlow: { value: glow } }), order);
  const hide = (g) => { g.visible = false; scene.add(g); return g; };

  const bursts = Array.from({ length: 4 }, () => { const m = hide(paint(sheet, 30, 1)); cell(m, 1, 4, 2); return { m, t: 9, x: 0, y: 0 }; }); let nextBurst = 0;
  const faller = hide(paint(fallMap, 60, .75)), scooter = hide(paint(fallMap, 59, .7)), crane = hide(paint(fallMap, 58, .9));
  const cards = Array.from({ length: 9 }, (_, i) => ({ m: hide(paint(sheet, 57, 1)), x: 0, y: 0, vx: 0, vy: 0, s: i })); let falling = -1;
  // Loose letters reuse the props painting so they match the ones you collect.
  const useLetters = (map) => { for (const c of cards) { c.m.material.uniforms.map.value = map; c.m.material.uniforms.uRect.value.set(0, 0, .25, .5); } };

  return {
    useLetters,
    lantern() { const g = new THREE.Group(), ring = mesh(mat(RING, { uClose: { value: 1 }, uNear: { value: 0 } }), 26), body = paint(sheet, 27, 1); cell(body, 0, 4, 2); ring.scale.set(3.1, 3.1, 1); g.add(ring, body); g.userData = { ring, body }; return g; },
    drawLantern(g, time, phase, eta, near) { const { ring, body } = g.userData, s = 1.42 * (1 + (near ? .12 : .025) * Math.sin(time * (near ? 16 : 2.4) + phase)); body.scale.set(s, s, 1); body.rotation.z = Math.sin(time * 1.6 + phase) * .10; ring.material.uniforms.uClose.value = clamp(eta / .75); ring.material.uniforms.uNear.value = near ? 1 : 0; },
    burst(x, y) { const b = bursts[nextBurst++ % bursts.length]; b.t = 0; b.x = x; b.y = y; },
    wire(width, sag) {
      const g = new THREE.Group(), line = mesh(mat(WIRE, { uWidth: { value: 1 }, uSag: { value: 0 }, uHot: { value: 0 }, uAt: { value: 0 }, uSize: { value: new THREE.Vector2(1, 1) } }), 24), ends = [0, 1].map(() => { const e = paint(sheet, 23, .9); cell(e, 0, 4, 2); e.scale.set(1.15, 1.15, 1); g.add(e); return e; });
      g.add(line); g.userData = { line, ends, hot: 0 }; return g;
    },
    // Paper lanterns carry both ends, so a wire can hang anywhere in the sky.
    fitWire(g, width, sag) { const { line, ends } = g.userData, u = line.material.uniforms, H = sag + 1.6; line.scale.set(width + 1, H, 1); u.uSize.value.set(width + 1, H); u.uWidth.value = width; u.uSag.value = sag; line.position.set(0, .5 - H / 2, 0); ends[0].position.x = -width / 2; ends[1].position.x = width / 2; g.userData.hot = 0; },
    drawWire(g, dt, time, riding, at) { const d = g.userData, u = d.line.material.uniforms; d.hot += ((riding ? 1 : 0) - d.hot) * Math.min(1, dt * 9); u.uHot.value = d.hot; u.uAt.value = at; d.ends.forEach((e, i) => { e.position.y = .56 + Math.sin(time * 1.8 + i * 2) * .06; e.rotation.z = Math.sin(time * 1.2 + i) * .08; }); },
    koi(width) {
      const [W, H] = atlas.koi.size, [r0, top, r1] = atlas.koi.ridge, k = width / (r1 - r0), g = new THREE.Group(), body = mesh(mat(KOI_F, { map: { value: koiMap }, uRide: { value: 0 }, uFlex: { value: 0 } }, KOI_V), 24, new THREE.PlaneGeometry(1, 1, 36, 2));
      body.scale.set(W * k, H * k, 1); body.position.set((W / 2 - (r0 + r1) / 2) * k, (top - H / 2) * k, 0); body.material.uniforms.uFlex.value = -body.position.x; g.add(body); g.userData = { body, ride: 0 }; return g;
    },
    drawKoi(g, dt, riding) { const d = g.userData; d.ride += ((riding ? 1 : 0) - d.ride) * Math.min(1, dt * 4); d.body.material.uniforms.uRide.value = d.ride; },
    badge() { const g = new THREE.Group(), glow = mesh(mat(RING, { uClose: { value: 1.1 }, uNear: { value: .5 } }), 26), m = paint(sheet, 27, 1); glow.scale.set(3.4, 3.4, 1); g.add(glow, m); g.userData = { m, t: 0, out: 0 }; return hide(g); },
    setBadge(g, i) { cell(g.userData.m, i + 2, 4, 2); g.userData.out = 0; },
    drawBadge(g, dt, time, taken) { const d = g.userData; if (taken) d.out += dt * (taken === 'yes' ? 3 : 5); const s = 1.5 * (taken === 'yes' ? 1 + d.out * .9 : 1) * (1 + .03 * Math.sin(time * 4)); d.m.scale.set(s, s, 1); const a = clamp(1 - d.out); d.m.material.uniforms.uAlpha.value = a; g.children[0].material.uniforms.uAlpha.value = a; },
    // The crane that catches you. t 0..1 while it carries.
    showCrane(on, x, y, time) { crane.visible = on; if (!on) return; cell(crane, Math.sin(time * 15) > 0 ? 6 : 7, 3, 3); crane.scale.set(3.6, 3.6, 1); crane.position.set(x, y - .75, 0); },
    startFall(x, y, n) { falling = 0; scooter.position.set(x, y - .1, 0); cards.forEach((c, i) => { c.on = i < Math.max(3, Math.min(9, n + 3)); c.x = x - .2; c.y = y + .5; const a = .5 + i * .33; c.vx = Math.cos(a) * (2.2 + i % 3); c.vy = 5 + (i % 4) * 1.3; }); },
    // Startled, reaching, then the parasol. The scooter tumbles away on its own.
    drawFall(dt, x, y, moved) {
      if (falling < 0) return; falling += dt; const t = falling, i = t < .24 ? 0 : t < .46 ? 1 : t < .62 ? 2 : Math.sin((t - .62) * 1.9) > .1 ? 4 : 3, open = clamp((t - .62) / .22), pop = i > 2 ? 1 + .22 * Math.sin(open * Math.PI) : 1, swing = i > 2 ? Math.sin((t - .62) * 1.9) * .20 * open : t < .46 ? -t * 1.6 : -.15;
      faller.visible = true; cell(faller, i, 3, 3); faller.scale.set(3.3 * pop, 3.3 * (i > 2 ? 2 - pop : 1), 1); faller.position.set(x + Math.sin(swing) * .8, y + .35, 0); faller.rotation.z = swing;
      scooter.visible = t > .46; if (t > .46) { const s = t - .46; if (s <= dt) scooter.position.set(x + .35, y - .5, 0); cell(scooter, 5, 3, 3); scooter.scale.set(2.9, 2.9, 1); scooter.position.x += (1.4 - s) * dt; scooter.position.y -= (1 + s * 13) * dt; scooter.rotation.z = -s * 3.2; }
      cards.forEach((c, n) => { c.m.visible = !!c.on; if (!c.on) return; c.vy += (-1.1 - c.vy) * Math.min(1, dt * 2.1); c.vx += (-.8 - c.vx) * Math.min(1, dt * 1.4); c.x += c.vx * dt - moved * .4; c.y += (c.vy + Math.sin(t * 3 + n) * .7) * dt; const f = Math.cos(t * 5 + n * 1.3); c.m.position.set(c.x, c.y, 0); c.m.scale.set(.95 * (Math.abs(f) * .7 + .3) * Math.sign(f || 1), .95, 1); c.m.rotation.z = Math.sin(t * 1.7 + n) * .5; });
    },
    reset() { falling = -1; for (const m of [faller, scooter, crane]) m.visible = false; for (const c of cards) c.m.visible = false; for (const b of bursts) { b.t = 9; b.m.visible = false; } },
    update(dt, moved) { for (const b of bursts) { if (b.t > .55) { b.m.visible = false; continue; } b.t += dt; b.x -= moved; const s = 1.5 + 2.2 * (1 - Math.exp(-b.t * 7)); b.m.visible = true; b.m.position.set(b.x, b.y - b.t * b.t * 2, 0); b.m.scale.set(s, s, 1); b.m.rotation.z = b.t * .8; b.m.material.uniforms.uAlpha.value = clamp(1.15 - b.t * 2.1); } },
  };
}

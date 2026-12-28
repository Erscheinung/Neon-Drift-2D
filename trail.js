// ============================================================
// TRAIL: a painted plume taller than the rider, woven from three strands that keep
// the last tier's painting inside the new one, with flowers that open along it.
// It reaches full height just behind the scooter, because only a quarter of the
// screen lies back there to show it off.
// ============================================================
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { loadTexture } from './city.js';

const POINTS = 90, GAP = .15, BLOOMS = 220, STRANDS = 3, TAU = Math.PI * 2;
const SHAPE = 11.4;                        // length of one painting over its height
const HALF = [.92, 1.08, 1.24, 1.42];      // half height of the plume at each tier
const PREMULT = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Cells in bloom.webp, six across. What opens on the ribbon, what drifts off it.
const SETS = [
  { open: [0, 4, 9, 0, 5], drift: [12, 13, 12, 15], every: .95, size: .52 },
  { open: [0, 1, 3, 4, 5, 10, 7, 2], drift: [12, 13, 14, 15, 16], every: .62, size: .62 },
  { open: [2, 1, 5, 6, 8, 11, 18], drift: [14, 17, 13, 18, 19, 14], every: .55, size: .70 },
  { open: [1, 3, 8, 5, 21, 6, 22], drift: [22, 18, 20, 15, 12, 22, 19], every: .46, size: .78 },
];
const FLAPS = new Set([18, 19]), GLOWS = new Set([21, 22]), FLIES = new Set([18, 19, 20]);
export const trailTier = (multiplier) => multiplier >= 5 ? 3 : multiplier >= 3 ? 2 : multiplier >= 2 ? 1 : 0;

const RIBBON_VERT = `attribute vec4 aData; attribute float aStrand; varying vec4 d; varying float strand; void main() { d = aData; strand = aStrand; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
// d = distance along the painting, across, age 0..1, painting index
const RIBBON_FRAG = `uniform sampler2D map; uniform float uTime, uNight; varying vec4 d; varying float strand;
  vec4 paint(float row, vec2 p) { return texture2D(map, vec2(p.x, 1. - (row + clamp(p.y, .02, .98)) / 4.)); }
  void main() {
    vec2 p = vec2(d.x, d.y + sin(d.x * 60. - uTime * 3.) * .02 * d.z);
    float row = floor(d.w + .001), mixer = smoothstep(.2, .8, d.w - row);
    vec4 a = paint(row, p); if (mixer > .001) a = mix(a, paint(min(3., row + 1.), p), mixer);
    float lum = dot(a.rgb, vec3(.35, .5, .15));
    // Watercolour drying: the tail breaks up along the paint, pale strokes last.
    float gone = smoothstep(.60, 1., d.z), keep = smoothstep(gone * 1.25 - .22, gone * 1.25 + .06, lum * .75 + .16 * sin(d.x * 160. + d.y * 9.) + .22);
    float sheen = pow(.5 + .5 * sin(d.x * 62. + d.y * 3.5 - uTime * 6.), 7.) * (1. - d.z);
    vec3 c = a.rgb * mix(1.02, 1.14, uNight) + sheen * vec3(.20, .17, .15);
    float al = a.a * keep * (1. - gone * .55);
    // Back to front: a soft wash of colour, the older painting, then the new one.
    if (strand < .5) { float mid = 1. - abs(d.y * 2. - 1.); al *= .34 * smoothstep(0., .5, mid); c = mix(c, vec3(1., .72, .80), .15); }
    else if (strand < 1.5) c *= .86;
    gl_FragColor = vec4(c * al, al);
  }`;
const BLOOM_VERT = `attribute vec4 aPlace, aLook; varying vec2 vUv; varying vec2 vLook; varying vec2 q;
  void main() { q = position.xy; float c = cos(aPlace.w), s = sin(aPlace.w); vec2 p = position.xy * aPlace.z * vec2(aLook.y, 1.); p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + aPlace.xy;
    float col = mod(aLook.x, 6.), row = floor(aLook.x / 6.); vUv = vec2((col + uv.x) / 6., 1. - (row + 1. - uv.y) / 4.); vLook = aLook.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0., 1.); }`;
const BLOOM_FRAG = `uniform sampler2D map; varying vec2 vUv, vLook, q; void main() { vec4 a = texture2D(map, vUv); float g = exp(-dot(q, q) * 14.) * smoothstep(.5, .3, length(q)) * vLook.y; gl_FragColor = vec4(a.rgb * a.a * (1. + vLook.y * .35), a.a) * vLook.x + vec4(vec3(1., .66, .30) * g * .55, 0.) * vLook.x * (1. - a.a); }`;

export async function createTrail(scene, base = './assets/city/') {
  const [ribbonMap, bloomMap] = await Promise.all([loadTexture(base + 'trails.webp'), loadTexture(base + 'bloom.webp')]);
  ribbonMap.wrapS = THREE.RepeatWrapping;

  const px = new Float32Array(POINTS), py = new Float32Array(POINTS), pd = new Float32Array(POINTS), pu = new Float32Array(POINTS), pt = new Float32Array(POINTS), tracks = [px, py, pd, pu, pt];
  const V = POINTS * 2, pos = new Float32Array(V * STRANDS * 3), data = new Float32Array(V * STRANDS * 4), strandOf = new Float32Array(V * STRANDS), index = new Uint16Array((POINTS - 1) * 6 * STRANDS);
  for (let s = 0, k = 0; s < STRANDS; s++) { strandOf.fill(s, s * V, (s + 1) * V); for (let i = 0; i < POINTS - 1; i++) { const a = s * V + i * 2; for (const v of [a, a + 1, a + 2, a + 1, a + 3, a + 2]) index[k++] = v; } }
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  ribbonGeo.setAttribute('aData', new THREE.BufferAttribute(data, 4).setUsage(THREE.DynamicDrawUsage));
  ribbonGeo.setAttribute('aStrand', new THREE.BufferAttribute(strandOf, 1));
  ribbonGeo.setIndex(new THREE.BufferAttribute(index, 1));
  const ribbonMat = new THREE.ShaderMaterial({ ...PREMULT, side: THREE.DoubleSide, uniforms: { map: { value: ribbonMap }, uTime: { value: 0 }, uNight: { value: 0 } }, vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG });
  const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat); ribbon.frustumCulled = false; ribbon.renderOrder = 35; scene.add(ribbon);

  const bloomGeo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
  bloomGeo.setAttribute('position', quad.attributes.position); bloomGeo.setAttribute('uv', quad.attributes.uv); bloomGeo.setIndex(quad.index);
  const place = new Float32Array(BLOOMS * 4), look = new Float32Array(BLOOMS * 4);
  bloomGeo.setAttribute('aPlace', new THREE.InstancedBufferAttribute(place, 4).setUsage(THREE.DynamicDrawUsage));
  bloomGeo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4).setUsage(THREE.DynamicDrawUsage));
  bloomGeo.instanceCount = 0;
  const blooms = new THREE.Mesh(bloomGeo, new THREE.ShaderMaterial({ ...PREMULT, side: THREE.DoubleSide, uniforms: { map: { value: bloomMap } }, vertexShader: BLOOM_VERT, fragmentShader: BLOOM_FRAG }));
  blooms.frustumCulled = false; blooms.renderOrder = 36; scene.add(blooms);

  const pool = Array.from({ length: BLOOMS }, () => ({ on: false }));
  let next = 0, time = 0, travelled = 0, along = 0, planted = 0, shed = 0, serial = 0, ready = false, tier = 0, quality = 2, headX = 0, headY = 0;

  function add(cell, x, y, size, vx, vy, hold, life) {
    const b = pool[next]; next = (next + 1) % (quality === 2 ? BLOOMS : quality === 1 ? 120 : 60);
    const r = Math.random;
    Object.assign(b, { on: true, cell, x, y, size, vx, vy, hold, life, t: 0, rot: (r() - .5) * 1.4, spin: (r() - .5) * 5, flip: r() * TAU, flipRate: 3 + r() * 5, sway: r() * TAU });
  }
  // Loose petals: anything that flies picks its own way up, the rest falls.
  function scatter(n, x, y, power, set) {
    for (let i = 0; i < n; i++) {
      const cell = set.drift[(serial + i) % set.drift.length], a = Math.PI * (.12 + .9 * Math.random()), v = power * (.4 + Math.random() * .8);
      add(cell, x + (Math.random() - .5) * .6, y + (Math.random() - .3) * .4, .22 + Math.random() * .24 + (FLIES.has(cell) ? .14 : 0), Math.cos(a) * v, Math.sin(a) * v, 0, 1.1 + Math.random() * .9);
    }
    serial += n;
  }

  return {
    reset() { ready = false; tier = 0; travelled = along = planted = 0; for (const b of pool) b.on = false; bloomGeo.instanceCount = 0; },
    setQuality(q) { quality = q; for (const b of pool) b.on = false; next = 0; },
    boost() { scatter(5, headX, headY - .3, 2.2, SETS[trailTier(tier)]); },
    perfect(chain) { scatter(Math.min(34, 12 + chain * 2), headX, headY - .2, 5.2, SETS[trailTier(tier)]); },
    // A new tier announces itself: a ring of its own flowers opens around the rider.
    bloom(multiplier) { const set = SETS[trailTier(multiplier)]; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; add(set.open[i % set.open.length], headX - .2 + Math.cos(a) * .5, headY + .4 + Math.sin(a) * .5, set.size * .95, Math.cos(a) * 3.4, Math.sin(a) * 3.4, 0, 1.3); } },
    // Flowers spring up along a roof from where you touched down.
    grow(x, y, width) { const set = SETS[trailTier(tier)], n = Math.min(9, Math.floor(width / .7)); for (let i = 0; i < n; i++) { add(set.open[(serial + i) % set.open.length], x + .35 + i * .66, y + .16 + (i % 2) * .12, set.size * (.62 + (i % 3) * .14), 0, 0, 1.5, .8); pool[(next + pool.length - 1) % pool.length].t = -.05 * i; } serial += n; },
    update(dt, { x, y, moved, multiplier, night, speed, grounded, angle = 0, fade = 0 }) {
      // In the air the plume is flung out by the turning scooter, so flips draw waves.
      if (!grounded) y += Math.sin(angle) * .24;
      headX = x; headY = y; tier = multiplier; time += dt; travelled += moved;
      const t = trailTier(multiplier), set = SETS[t], half = HALF[t] * (quality === 0 ? .8 : 1); along += moved / (SHAPE * 2 * half);
      if (!ready) { ready = true; for (let i = 0; i < POINTS; i++) { px[i] = x - i * .02; py[i] = y; pd[i] = travelled - i * .02; pu[i] = along - i * .001; pt[i] = t; } }
      for (let i = 1; i < POINTS; i++) px[i] -= moved;
      px[0] = x; py[0] = y; pd[0] = travelled; pu[0] = along;
      // Lay points by distance, never by frame, so the paint is even at any speed or frame rate.
      for (let n = 0; n < 24 && pd[0] - pd[1] >= GAP * 2; n++) {
        const k = GAP / (pd[0] - pd[1]); for (const a of tracks) a.copyWithin(2, 1, POINTS - 1);
        for (const a of [px, py, pd, pu]) a[1] = a[2] + (a[0] - a[2]) * k; pt[1] = pt[2] + clamp(t - pt[2], -.08, .08);
      }
      pt[0] = pt[1];

      let nx = 0, ny = 1; const full = half;
      for (let i = 0; i < POINTS; i++) {
        const a = Math.max(0, i - 6), b = Math.min(POINTS - 1, i + 6), dx = px[a] - px[b], dy = py[a] - py[b], len = Math.hypot(dx, dy) || 1, age = i / (POINTS - 1), back = travelled - pd[i];
        nx += (-dy / len - nx) * .4; ny += (dx / len - ny) * .4; const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m;
        // A scarf's width at the scooter, full height about two units behind it.
        const open = .09 + .91 * smooth(.1, 2.3, back) ** .8, lift = .42 * smooth(.3, 4, back) + age * .3, silk = .90 + .10 * Math.sin(pd[i] * .9 + time * 1.4), drift = Math.sin(pd[i] * .62 + time * 1.9) * .30 * smooth(.6, 4, back);
        for (let s = 0; s < STRANDS; s++) {
          const weave = s === 1 ? Math.sin(pd[i] * .78 - time * .9) * full * .80 * open : s === 0 ? Math.sin(pd[i] * .4 + time * .7) * .35 * open : 0;
          const w = full * open * silk * (s === 0 ? 1.55 : s === 1 ? .58 : 1), o = drift + weave, cx = px[i] + nx * o, cy = py[i] + ny * o + lift, k = (s * V + i * 2) * 3, d = (s * V + i * 2) * 4;
          pos[k] = cx + nx * w; pos[k + 1] = cy + ny * w; pos[k + 3] = cx - nx * w; pos[k + 4] = cy - ny * w;
          data[d] = data[d + 4] = s === 2 ? pu[i] : pu[i] * (s ? 1.75 : .7) + s * .37 + .2; data[d + 1] = 0; data[d + 5] = 1; data[d + 2] = data[d + 6] = Math.min(1, age + fade); data[d + 3] = data[d + 7] = s === 1 ? Math.max(0, pt[i] - 1) : pt[i];
        }
      }
      ribbonGeo.attributes.position.needsUpdate = ribbonGeo.attributes.aData.needsUpdate = true;
      ribbonMat.uniforms.uTime.value = time % 1000; ribbonMat.uniforms.uNight.value = night;

      // Plant along the path by distance, so flowers stand where you rode.
      const gap = set.every * (quality === 2 ? 1 : 1.9);
      if (travelled - planted > gap) {
        planted = travelled; const cell = set.open[serial % set.open.length], side = serial++ % 2 ? 1 : -1, off = full * (.35 + Math.random() * .75);
        add(cell, x - 1.1, y + side * off * .8 + .2, set.size * (.72 + Math.random() * .55), 0, 0, .5 + Math.random() * .7, 1.0);
      }
      shed += dt * (speed * .35 + t * 3) * (quality === 2 ? 1 : .5);
      while (shed > 1) { shed--; scatter(1, x - 1 - Math.random() * 3, y + (Math.random() - .4) * full, .9, set); }

      let n = 0;
      for (const b of pool) {
        if (!b.on) continue;
        b.t += dt; b.x -= moved; const free = b.t - b.hold;
        if (free > b.life || b.x < -24) { b.on = false; continue; }
        const flies = FLIES.has(b.cell);
        if (free > 0) {
          b.vx += (-.7 - b.vx) * Math.min(1, dt * 1.9); b.vy += ((flies ? 1.5 : -.75) - b.vy) * Math.min(1, dt * 1.7);
          b.x += (b.vx + Math.sin(time * 3 + b.sway) * .5) * dt; b.y += (b.vy + Math.cos(time * 2.3 + b.sway) * .45) * dt; b.rot += b.spin * dt * (flies ? .1 : 1);
        }
        // Opens past full size, settles, then lets go.
        if (b.t < 0) continue;
        const o = clamp(b.t / .34, 0, 1), open = 1 + 2.4 * (o - 1) ** 3 + 1.4 * (o - 1) ** 2, bud = b.hold ? open : .5 + .5 * open, k = n++ * 4;
        const turn = FLAPS.has(b.cell) ? .35 + .65 * Math.abs(Math.sin(time * 11 + b.sway)) : b.cell >= 12 && b.cell <= 17 ? Math.cos(b.flip + b.t * b.flipRate) : 1;
        place[k] = b.x; place[k + 1] = b.y; place[k + 2] = b.size * bud * (1 - .35 * smooth(.5, 1, free / b.life)); place[k + 3] = b.rot + Math.sin(time * 2 + b.sway) * .12;
        look[k] = b.cell; look[k + 1] = Math.abs(turn) < .14 ? .14 : turn; look[k + 2] = 1 - smooth(.55, 1, free / b.life); look[k + 3] = GLOWS.has(b.cell) ? 1 : 0;
      }
      bloomGeo.instanceCount = n; bloomGeo.attributes.aPlace.needsUpdate = bloomGeo.attributes.aLook.needsUpdate = true;
    },
  };
}

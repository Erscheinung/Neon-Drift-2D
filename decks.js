// ============================================================
// ROOFTOPS: painted homes hanging under a rideable neon edge.
// The timber's top is exactly the collision surface (group y + 0.2).
// Homes are only ever scaled evenly, never stretched.
// ============================================================
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { GRADE, loadTexture, paintedMaterial, world } from './city.js';

const TOP = 0.2, BEAM_H = 0.27, DROP = 0.80, NEON_PX = 1 / 185, PX = 1 / 96;
const quad = new THREE.PlaneGeometry(1, 1);
const PREMULT = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const VERT = `varying vec2 vQ, vP; uniform vec2 uSize; uniform float uAspect;
  void main() { vQ = position.xy * uSize; vec4 q = projectionMatrix * modelViewMatrix * vec4(position, 1.); vP = q.xy / q.w * vec2(uAspect, 1.); gl_Position = q; }`;

const BEAM = `${GRADE}
  uniform sampler2D map; uniform vec4 uRect; uniform vec2 uSize; varying vec2 vQ, vP;
  void main() {
    vec2 k = vQ / uSize + .5; vec4 a = texture2D(map, mix(uRect.xy, uRect.zw, k));
    vec3 c = mix(duskGrade(a.rgb), moonlit(a.rgb), uNight);
    c *= mix(.62, 1.08, smoothstep(.0, .9, k.y));
    c += vec3(.10, .80, .92) * smoothstep(.45, 1., k.y) * mix(.10, .22, uNight);
    float ink = smoothstep(.0, .035, min(vQ.x + uSize.x * .5, uSize.x * .5 - vQ.x)) * smoothstep(0., .10, k.y);
    c = mix(vec3(.07, .045, .09), c, ink); gl_FragColor = vec4(c, 1.);
  }`;

// Real sign tube. Every roof has two circuits: the edge you ride and a trim that
// chases along below it. Glass is lit from the painting's own depth, so a tube is
// saturated at its rim and pale at its heart. Some sections hum, stutter or die,
// and a Perfect landing jolts them all back to life.
const TUBE = `${GRADE}
  uniform sampler2D map, light; uniform vec4 uRect; uniform vec2 uSize; uniform vec3 uA, uB; uniform float uSeed, uFix, uCalm; varying vec2 vQ, vP;
  float hash(float n) { return fract(sin(n * 91.17 + uSeed * 7.31) * 43758.55); }
  // 1 = steady, ~.05 = dead. Sections fail one at a time, never the first or last.
  float section(float id, float last, float bad) {
    float h = hash(id), hum = .95 + .05 * sin(uTime * 31. + h * 40.); if (id < .5 || id > last - .5 || hash(id - 1.) < bad) return hum;
    if (h > bad) return hum;
    float beat = floor(uTime * 9. + h * 60.), gate = step(.80, fract(sin(floor(uTime * .55 + h * 9.) * 12.9 + h * 50.) * 4375.5));
    float buzz = step(.42, fract(sin(beat * 78.2 + h * 30.) * 4375.5)), sick = mix(1., buzz * .85 + .12, gate), dead = .05 + .75 * gate * buzz * step(.6, fract(beat * .37));
    float s = h < bad * .42 ? dead : sick; return mix(mix(s, h < bad * .42 ? .05 : 1., uCalm), hum, uFix);
  }
  vec3 glassLit(vec3 tint, float depth, float on) { vec3 rim = tint * tint * (.95 + .3 * depth) + tint * .12, heart = mix(tint, vec3(1.), .90); return mix(rim, heart, smoothstep(.42, .95, depth) * on); }`;
const RAIL = `${TUBE}
  uniform float uWidth, uHitX, uHitT, uHot, uMove, uDrop;
  void main() {
    float half_ = uWidth * .5, x = vQ.x + half_, y = -vQ.y + uDrop;             // y runs down from the riding surface
    float inside = step(0., x) * step(x, uWidth); vec2 k = vec2(clamp(x, .01, uWidth - .01) / uWidth, 0.);
    vec2 uv = vec2(mix(uRect.x, uRect.z, k.x), 0.); float ty = y / uDrop; uv.y = 1. - (uRect.y + (uRect.w - uRect.y) * ty);
    float body = inside * step(0., ty) * step(ty, 1.);
    vec4 a = texture2D(map, uv) * body; vec3 l = texture2D(light, uv).rgb * body;
    float n1 = max(2., floor(uWidth / 1.25 + .5)), n2 = max(2., floor(uWidth / .85 + .5)), s1 = min(floor(x / uWidth * n1), n1 - 1.), s2 = min(floor(x / uWidth * n2), n2 - 1.);
    float away = abs(vQ.x - uHitX), pulse = exp(-pow((away - uHitT * 9.) * 1.3, 2.)) * exp(-uHitT * 2.2) * step(uHitT, 3.);
    float onA = max(section(max(s1, 0.), n1 - 1., .20), pulse), chase = .62 + .38 * smoothstep(.1, .9, .5 + .5 * sin(x * 2.4 - uTime * 4.2)), onB = max(section(max(s2, 0.) + 40., n2 + 39., .30) * mix(chase, .85, uCalm), pulse);
    vec3 hot = mix(vec3(1., .72, .50), vec3(1., .93, .62), uHot), A = mix(uA, hot, pulse * .8), B = mix(uB, hot, pulse * .8);
    float second = smoothstep(.35, .65, l.b), on = mix(onA, onB, second); vec3 tint = mix(A, B, second), art = mix(duskGrade(a.rgb), moonlit(a.rgb) * 1.25, uNight);
    float glass = smoothstep(.02, .16, l.r), night = mix(.86, 1., uNight);
    vec3 cold = art * mix(vec3(.55), tint, .35) * .75, c = mix(art, mix(cold, glassLit(tint, l.r, on), on), glass);
    c += tint * l.g * on * night * (.34 + 1.05 * a.rgb) * (1. - glass);
    // Light in the air: a tight sheath, a wide bloom above the edge, and lamps on both ends.
    float d = length(vec2(max(abs(vQ.x) - half_, 0.), max(abs(y - .07) - .05, 0.)));
    // Light spills past a dead section, so the glow fades across joints instead of stopping at them.
    float sx = clamp(x / uWidth, 0., 1.) * n1 - .5, i0 = clamp(floor(sx), 0., n1 - 1.), i1 = min(i0 + 1., n1 - 1.), spill = max(mix(section(i0, n1 - 1., .20), section(i1, n1 - 1., .20), smoothstep(0., 1., clamp(sx - i0, 0., 1.))), pulse);
    float air = (exp(-d * 8.) * .60 + exp(-d * 2.5) * .26) * smoothstep(1.15, .25, d) * spill * (1. + pulse * 1.6), below = l.g * on * .55;
    float lamp = exp(-pow(length(vec2(abs(vQ.x) - half_, y - .07)) * 5.4, 2.)) * (.85 + .6 * uMove);
    // A failing joint spits a spark as it catches.
    float seam = abs(fract(x / uWidth * n1 + .5) - .5) * uWidth / n1, spit = (1. - uCalm) * step(.965, fract(sin(floor(uTime * 14.) * 3.7 + s1 * 9.1 + uSeed) * 4375.5)) * step(section(max(s1, 0.), n1 - 1., .20), .5) * inside * exp(-(seam * seam + (y - .07) * (y - .07)) * 90.);
    vec3 haze = (A * air + tint * below * (1. - a.a)) * night + mix(A, vec3(1.), .55) * lamp + vec3(1., .85, .6) * spit * 2.;
    float cover = a.a; gl_FragColor = vec4(c * cover + haze * (1. - glass * .75 * cover), clamp(cover + air * .20 + lamp * .5, 0., 1.));
  }`;
const SIGN = `${TUBE}
  void main() {
    vec2 k = vQ / uSize + .5, uv = mix(uRect.xy, uRect.zw, k); vec4 a = texture2D(map, uv); vec3 l = texture2D(light, uv).rgb;
    float s = section(3., 9., .55), on = max(s, uFix), glass = smoothstep(.02, .16, l.r); vec3 art = mix(duskGrade(a.rgb), moonlit(a.rgb) * 1.2, uNight);
    vec3 c = mix(art, mix(art * mix(vec3(.55), uA, .35) * .7, glassLit(uA, l.r, on), on), glass) + uA * l.g * on * (.45 + a.rgb) * (1. - glass) * mix(.6, 1., uNight);
    float air = l.g * on * .7 * (1. - a.a); gl_FragColor = vec4(c * a.a + uA * air * mix(.6, 1., uNight), clamp(a.a + air * .2, 0., 1.));
  }`;

// Two circuits a roof, always from opposite sides of the wheel.
const NEON = [[0xff2e93, 0x1fe5ff], [0x18e0ff, 0xff4fc3], [0xff7a1c, 0xff36c8], [0xa24bff, 0x35ffb4], [0x38ffa0, 0xff5a7d], [0xffd02e, 0xff3f6e], [0xff3d58, 0x4fd8ff]].map((p) => p.map((h) => new THREE.Color().setHex(h, THREE.LinearSRGBColorSpace)));

export async function createDecks(atlas, base = './assets/city/') {
  const [map, light, tubes, tubeLight] = await Promise.all([loadTexture(base + 'decks.webp'), loadTexture(base + 'decks-light.webp', true), loadTexture(base + 'neon.webp'), loadTexture(base + 'neon-light.webp', true)]);
  const [NW, NH] = atlas.neon.size, rails = atlas.neon.rails, signs = atlas.neon.signs, still = matchMedia('(prefers-reduced-motion: reduce)');
  const tube = () => ({ map: { value: tubes }, light: { value: tubeLight }, uRect: { value: new THREE.Vector4() }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uSeed: { value: 0 }, uFix: { value: 0 }, uCalm: { value: 0 } });
  const [W, H] = atlas.decks.size, houses = atlas.decks.houses, beams = atlas.decks.beams;
  const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ ...PREMULT, vertexShader: VERT, fragmentShader, uniforms: { ...world, uSize: { value: new THREE.Vector2(1, 1) }, ...uniforms } });

  function build() {
    const group = new THREE.Group();
    const add = (m, order) => { const mesh = new THREE.Mesh(quad, m); mesh.renderOrder = order; mesh.frustumCulled = false; group.add(mesh); return mesh; };
    const home = add(paintedMaterial(map, light), 20);
    const beam = add(mat(BEAM, { map: { value: map }, uRect: { value: new THREE.Vector4() } }), 21);
    const rail = add(mat(RAIL, { ...tube(), uDrop: { value: DROP }, uWidth: { value: 1 }, uHitX: { value: 0 }, uHitT: { value: 9 }, uHot: { value: 0 }, uMove: { value: 0 } }), 22);
    const sign = add(mat(SIGN, tube()), 23);
    // Two thin guide cables show how far a moving roof travels.
    const cable = new THREE.BufferGeometry(); cable.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -1, 0, -.5, 1, 0, .5, -1, 0, .5, 1, 0], 3));
    const track = new THREE.LineSegments(cable, new THREE.LineBasicMaterial({ color: 0xffc58a, transparent: true, opacity: .5, depthTest: false })); track.renderOrder = 19; track.visible = false; group.add(track);
    group.userData = { home, beam, rail, sign, swing: 0, swingV: 0, track, lit: .2, goal: .2, kind: -1 };
    return group;
  }

  function resize(group, width, serial = 0) {
    const u = group.userData, want = (b) => Math.abs(Math.log(width * .95 / ((b[2] - b[0]) * PX)));
    const best = houses.map((_, i) => i).sort((a, b) => want(houses[a]) - want(houses[b])); const i = best[serial % 3], b = houses[i];
    const s = Math.min(width * .95 / (b[2] - b[0]), 1.95 / (b[3] - b[1])), w = (b[2] - b[0]) * s, h = (b[3] - b[1]) * s;
    u.home.material.uniforms.uRect.value.set(b[0] / W, 1 - b[3] / H, b[2] / W, 1 - b[1] / H);
    u.home.scale.set(w, h, 1); u.home.position.set(0, TOP - BEAM_H - h / 2 + .03, 0);
    const bm = beams[serial % beams.length], span = Math.min(bm[2] - bm[0] - 8, width / BEAM_H * (bm[3] - bm[1])), x0 = bm[0] + 4 + (serial * 137) % Math.max(1, bm[2] - bm[0] - 8 - span);
    u.beam.material.uniforms.uRect.value.set(x0 / W, 1 - bm[3] / H, (x0 + span) / W, 1 - bm[1] / H);
    u.beam.scale.set(width, BEAM_H, 1); u.beam.material.uniforms.uSize.value.set(width, BEAM_H); u.beam.position.set(0, TOP - BEAM_H / 2, 0);
    // The glass sits exactly on the riding surface; each roof is cut from a new stretch of tubing.
    const ru = u.rail.material.uniforms, [ry0, ry1, tube0] = rails[serial % rails.length], px = Math.min(NW - 8, width / NEON_PX), rx = 4 + (serial * 311) % Math.max(1, NW - 8 - px), [A, B] = NEON[(serial * 3 + (serial >> 2)) % NEON.length];
    u.rail.scale.set(width + 2.8, 4, 1); ru.uSize.value.set(width + 2.8, 4); ru.uWidth.value = width; ru.uHitT.value = 9; u.rail.position.set(0, TOP - DROP, 0);
    ru.uRect.value.set(rx / NW, tube0 / NH, (rx + px) / NW, (tube0 + DROP / NEON_PX) / NH); ru.uA.value.copy(A); ru.uB.value.copy(B); ru.uSeed.value = serial % 97; ru.uFix.value = 0;
    // Shop signs swing under some of the longer roofs.
    const su = u.sign.material.uniforms, sb = signs[(serial * 5 + 2) % signs.length], sw = (sb[2] - sb[0]) / 168, sh = (sb[3] - sb[1]) / 168;
    u.sign.visible = width > 3.2 && serial % 5 !== 1; u.signX = (serial % 2 ? 1 : -1) * (width / 2 - .5 - sw / 2); u.signH = sh; u.swing = u.swingV = 0;
    u.sign.scale.set(sw + .3, sh + .3, 1); su.uSize.value.set(sw + .3, sh + .3); const m = .15 * 168; su.uRect.value.set((sb[0] - m) / NW, 1 - (sb[3] + m) / NH, (sb[2] + m) / NW, 1 - (sb[1] - m) / NH); su.uA.value.copy(serial % 3 ? B : A); su.uSeed.value = serial % 89 + 11; su.uFix.value = 0;
    u.track.scale.x = width - .3; u.goal = u.lit = -1;
  }

  // Touchdown: the edge rings from the contact point; a Perfect lights the homes.
  function hit(group, localX, perfect) { const u = group.userData, r = u.rail.material.uniforms; r.uHitX.value = localX; r.uHitT.value = 0; r.uHot.value = perfect ? 1 : 0; u.goal = Math.max(u.goal, perfect ? 1 : .5); u.swingV += u.signX > localX ? 2.6 : -2.6; if (perfect) r.uFix.value = u.sign.material.uniforms.uFix.value = 1; }

  function update(group, dt, { moving = false, lift = 0 } = {}) {
    const u = group.userData, r = u.rail.material.uniforms, rest = 1 - world.uNight.value * (.78 - .7 * world.uEnergy.value);
    if (u.lit < 0) u.lit = rest; const to = Math.max(u.goal, rest); u.lit += (to - u.lit) * Math.min(1, dt * 4);
    u.home.material.uniforms.uLit.value = u.lit; r.uHitT.value = Math.min(9, r.uHitT.value + dt); r.uMove.value = moving ? .4 + .6 * lift : 0;
    r.uCalm.value = u.sign.material.uniforms.uCalm.value = still.matches ? 1 : 0;
    if (u.sign.visible) {
      const h = Math.min(dt, .033); u.swingV += (-u.swing * 26 - u.swingV * 1.1 + Math.sin(world.uTime.value * 1.3 + u.signX) * .25) * h; u.swing += u.swingV * h;
      const y0 = TOP - .30, s = Math.sin(u.swing), c = Math.cos(u.swing); u.sign.rotation.z = u.swing; u.sign.position.set(u.signX + s * u.signH / 2, y0 - c * u.signH / 2, 0);
    }
  }
  return { build, resize, hit, update };
}

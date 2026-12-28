import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';

const TAU = Math.PI * 2;
const FIXED_STEP = 1 / 120;
const MAX_DT = 0.1;
const SCARF_NODES = 9;
const EFFECTS = 96;
const BURSTS = 32;
const CENTRE = .42;                      // height of the shared centre of mass above the pivot
const ROCK = 3.1 * TAU;                  // how quickly a landing rocks itself level
const PALETTE = [[0, .95, 1], [.15, .8, 1], [1, .2, .65], [1, .62, .16], [1, .28, .9]];
const HEADLIGHT_COLOR = [.35, .93, 1];
const EFFECT_ATTRIBUTES = ['instanceOffset', 'instanceScale', 'instanceRotation', 'instanceColor', 'instanceAlpha', 'instanceKind'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const finite = (v, d = 0) => Number.isFinite(v) ? v : d;

export function criticallyDampedStep(value, velocity, target, frequency, dt) {
  dt = clamp(finite(dt), 0, MAX_DT);
  if (!dt) return [value, velocity];
  const omega = Math.max(.001, finite(frequency, 8)) * TAU;
  const x = value - target;
  const j = velocity + omega * x;
  const e = Math.exp(-omega * dt);
  return [target + (x + j * dt) * e, (velocity - omega * j * dt) * e];
}

export function actionAccent(kind, time) {
  const t = Math.max(0, finite(time));
  let compress, rebound, settle;
  if (kind === 'boost') { compress = -.06; rebound = .08; settle = 10 / 60; }
  else if (kind === 'perfect') { compress = -.1; rebound = .04; settle = 11 / 60; }
  else if (kind === 'clean') { compress = -.05; rebound = 0; settle = 9 / 60; }
  else if (kind === 'chain') { compress = -.045; rebound = .055; settle = 12 / 60; }
  else if (kind === 'nearMiss') { compress = -.025; rebound = .02; settle = 8 / 60; }
  else if (kind === 'crash') { compress = -.13; rebound = .02; settle = 18 / 60; }
  else return 0;
  if (t < 1 / 60) return compress * t * 60;
  if (t < 3 / 60) return compress + (rebound - compress) * (t * 30 - .5);
  if (t < settle) return rebound * (1 - (t - 3 / 60) / (settle - 3 / 60));
  return 0;
}

function rotate(x, y, a, out) {
  const c = Math.cos(a), s = Math.sin(a);
  out[0] = x * c - y * s; out[1] = x * s + y * c;
}
function anchor(atlas, key, x, y) {
  const a = atlas && atlas[key];
  return [finite(a && a[0], x), finite(a && a[1], y)];
}
function tierColor(tier) { return PALETTE[clamp(Math.floor(finite(tier)), 0, PALETTE.length - 1)]; }
function visualTier(tier) {
  const value = Math.floor(finite(tier));
  return value >= 5 ? 3 : value >= 3 ? 2 : value >= 2 ? 1 : 0;
}
function transparent(mat, additive) {
  mat.transparent = true; mat.depthWrite = false; mat.depthTest = true;
  mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
  mat.forceSinglePass = true;
  return mat;
}

function stepSpring(s, valueKey, velocityKey, target, frequency, dt) {
  dt = clamp(finite(dt), 0, MAX_DT);
  if (!dt) return;
  const omega = Math.max(.001, finite(frequency, 8)) * TAU, x = s[valueKey] - target, j = s[velocityKey] + omega * x, e = Math.exp(-omega * dt);
  s[valueKey] = target + (x + j * dt) * e;
  s[velocityKey] = (s[velocityKey] - omega * j * dt) * e;
}

function scarfMaterial() {
  return transparent(new THREE.ShaderMaterial({
    uniforms: { uEnergy: { value: .5 }, uOpacity: { value: .94 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float uEnergy;uniform float uOpacity;varying vec2 vUv;void main(){float edge=smoothstep(0.,.1,min(vUv.y,1.-vUv.y));float fold=.88+.12*sin(vUv.x*28.+vUv.y*8.);vec3 coral=vec3(1.,.25,.3),ink=vec3(.18,.03,.08);vec3 c=mix(ink,coral*(.85+.28*uEnergy),edge)*fold;float seam=smoothstep(.03,0.,abs(vUv.y-.5));c+=vec3(1.,.72,.52)*seam*(.25+.7*uEnergy);gl_FragColor=vec4(c,uOpacity*(.35+.65*edge));}`,
  }), false);
}

function effectsMaterial() {
  return transparent(new THREE.ShaderMaterial({
    vertexShader: `attribute vec3 instanceOffset;attribute vec2 instanceScale;attribute float instanceRotation;attribute vec3 instanceColor;attribute float instanceAlpha;attribute float instanceKind;varying vec2 vUv;varying vec3 vColor;varying float vAlpha;varying float vKind;void main(){float c=cos(instanceRotation),s=sin(instanceRotation);vec2 q=vec2(position.x*instanceScale.x,position.y*instanceScale.y);q=vec2(q.x*c-q.y*s,q.x*s+q.y*c);vUv=uv;vColor=instanceColor;vAlpha=instanceAlpha;vKind=instanceKind;gl_Position=projectionMatrix*modelViewMatrix*vec4(instanceOffset+vec3(q,0.),1.);}`,
    fragmentShader: `varying vec2 vUv;varying vec3 vColor;varying float vAlpha;varying float vKind;void main(){vec2 p=vUv-.5;float radial=1.-smoothstep(.08,.5,length(p));float brush=1.-smoothstep(.25,.5,abs(p.y));float a=(vKind>.5?brush:radial)*vAlpha;if(a<.002)discard;gl_FragColor=vec4(vColor,a);}`,
  }), true);
}

function makeScarfGeometry() {
  const vertices = SCARF_NODES * 4;
  const position = new Float32Array(vertices * 3), uv = new Float32Array(vertices * 2);
  const index = new Uint16Array((SCARF_NODES - 1) * 2 * 6);
  let v = 0;
  for (let tail = 0; tail < 2; tail++) for (let i = 0; i < SCARF_NODES; i++) for (let side = 0; side < 2; side++) {
    uv[v * 2] = i / (SCARF_NODES - 1); uv[v * 2 + 1] = side; v++;
  }
  let q = 0;
  for (let tail = 0; tail < 2; tail++) for (let i = 0; i < SCARF_NODES - 1; i++) {
    const a = tail * SCARF_NODES * 2 + i * 2;
    index[q++] = a; index[q++] = a + 1; index[q++] = a + 2; index[q++] = a + 1; index[q++] = a + 3; index[q++] = a + 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

function makeEffectsMesh() {
  const g = new THREE.PlaneGeometry(1, 1);
  g.setAttribute('instanceOffset', new THREE.InstancedBufferAttribute(new Float32Array(EFFECTS * 3), 3));
  g.setAttribute('instanceScale', new THREE.InstancedBufferAttribute(new Float32Array(EFFECTS * 2), 2));
  g.setAttribute('instanceRotation', new THREE.InstancedBufferAttribute(new Float32Array(EFFECTS), 1));
  g.setAttribute('instanceColor', new THREE.InstancedBufferAttribute(new Float32Array(EFFECTS * 3), 3));
  g.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(new Float32Array(EFFECTS), 1));
  g.setAttribute('instanceKind', new THREE.InstancedBufferAttribute(new Float32Array(EFFECTS), 1));
  const m = new THREE.InstancedMesh(g, effectsMaterial(), EFFECTS); m.count = 0; m.frustumCulled = false; return m;
}

function cell(atlas, name) {
  const cells = atlas && atlas.cells;
  return cells && (cells[name] || cells.cruise) || { u0: 0, v0: 0, u1: 1, v1: 1 };
}

export function createCourier({ scene, atlas = null, screenX = -3 } = {}) {
  const group = new THREE.Group();
  const state = { y: 0, vy: 0, grounded: true, held: false, flipAngle: 0, speed: 8, forwardBonus: 0, airTime: 0, tier: 0, energy: .5, night: 0, time: 0 };
  const pose = { name: '', timer: 0 };
  const spring = { squash: 0, squashV: 0, pitch: 0, pitchV: 0, bob: 0, bobV: 0, turn: 0, turnV: 0 };
  const flip = { previous: 0, accumulated: 0, initialized: false };
  const accent = { kind: '', time: 99 };
  const scarfAnchor = anchor(atlas, 'scarfAnchor', -.76, .16);
  const exhaustAnchor = anchor(atlas, 'exhaustAnchor', -.83, -.1);
  const lightAnchor = anchor(atlas, 'headlight', .95, .02);
  const pads = atlas && Array.isArray(atlas.pads) ? atlas.pads : [[-.42, -.36], [.42, -.36]];
  const scarfX = new Float32Array(SCARF_NODES * 2), scarfY = new Float32Array(SCARF_NODES * 2), scarfPX = new Float32Array(SCARF_NODES * 2), scarfPY = new Float32Array(SCARF_NODES * 2);
  const burst = { x: new Float32Array(BURSTS), y: new Float32Array(BURSTS), z: new Float32Array(BURSTS), sx: new Float32Array(BURSTS), sy: new Float32Array(BURSTS), rot: new Float32Array(BURSTS), r: new Float32Array(BURSTS), g: new Float32Array(BURSTS), b: new Float32Array(BURSTS), alpha: new Float32Array(BURSTS), life: new Float32Array(BURSTS), max: new Float32Array(BURSTS), kind: new Float32Array(BURSTS), count: 0 };
  const effects = { x: new Float32Array(EFFECTS), y: new Float32Array(EFFECTS), z: new Float32Array(EFFECTS), sx: new Float32Array(EFFECTS), sy: new Float32Array(EFFECTS), rot: new Float32Array(EFFECTS), r: new Float32Array(EFFECTS), g: new Float32Array(EFFECTS), b: new Float32Array(EFFECTS), alpha: new Float32Array(EFFECTS), kind: new Float32Array(EFFECTS), count: 0 };
  const out = [0, 0], out2 = [0, 0];
  const burstColor = [0, 0, 0];
  let trick = 'back', cheerTime = 0, scarfAccumulator = 0, rate = 0, neckX = scarfAnchor[0], neckY = scarfAnchor[1], quality = 2, padPulse = 0, lightPulse = 0, disposed = false;
  let sprite = null, scarf = null, effectsMesh = null, scarfMat = null;
  const ghosts = [];

  function setPose(name, accentName = 'clean') {
    if (name !== pose.name) showCell(name);
    pose.name = name; pose.timer = 0; accent.kind = accentName; accent.time = 0;
  }
  // Poses live on one sheet, the turned views of a roll or whirl on another.
  let shown = '';
  function showCell(name) {
    if (!sprite || name === shown) return; shown = name;
    const turned = atlas.tricks && atlas.tricks.cells[name], map = turned ? atlas.tricks.texture : atlas.texture;
    if (sprite.material.map !== map) sprite.material.map = map;
    {
      const c = turned || cell(atlas, name), uv = sprite.geometry.attributes.uv.array;
      uv[0] = c.u0; uv[1] = c.v0; uv[2] = c.u1; uv[3] = c.v0; uv[4] = c.u0; uv[5] = c.v1; uv[6] = c.u1; uv[7] = c.v1;
      sprite.geometry.attributes.uv.needsUpdate = true;
    }
  }
  function addBurst(x, y, z, sx, sy, rot, c, alpha, life, kind = 0) {
    let i = -1;
    for (let j = 0; j < burst.count; j++) if (burst.life[j] <= 0) { i = j; break; }
    if (i < 0) { if (burst.count >= BURSTS) return; i = burst.count++; }
    burst.x[i] = finite(x); burst.y[i] = finite(y); burst.z[i] = finite(z); burst.sx[i] = sx; burst.sy[i] = sy; burst.rot[i] = rot; burst.r[i] = c[0]; burst.g[i] = c[1]; burst.b[i] = c[2]; burst.alpha[i] = alpha; burst.life[i] = life; burst.max[i] = life; burst.kind[i] = kind;
  }
  function addEffect(x, y, z, sx, sy, rot, c, alpha, kind = 0) {
    if (effects.count >= Math.min(EFFECTS, 12 + quality * 28)) return;
    const i = effects.count++; effects.x[i] = finite(x); effects.y[i] = finite(y); effects.z[i] = finite(z); effects.sx[i] = Math.max(.001, sx); effects.sy[i] = Math.max(.001, sy); effects.rot[i] = finite(rot); effects.r[i] = c[0]; effects.g[i] = c[1]; effects.b[i] = c[2]; effects.alpha[i] = clamp(alpha, 0, 1); effects.kind[i] = kind;
  }
  function dust(impact, perfect) {
    const n = quality === 0 ? 3 : quality === 1 ? 5 : 8, c = perfect ? [1, .36, .58] : [.2, .9, 1];
    for (let i = 0; i < n; i++) { const side = i & 1 ? -1 : 1; addBurst(screenX + side * (.12 + (i % 4) * .16), state.y - .42, .08, .24 + Math.abs(impact) * .012, .045 + (i % 3) * .02, side * (.1 + (i % 3) * .14), c, .3 + Math.min(.45, Math.abs(impact) * .03), .32 + (i % 3) * .08, 1); }
    if (perfect) for (let i = 0; i < (quality === 0 ? 3 : quality === 1 ? 6 : 10); i++) addBurst(screenX + (i - 4) * .08, state.y - .12 + (i & 1) * .06, .11, .025, .15, (i & 1) ? -.4 : .4, [1, .78, .4], .7, .5, 0);
  }
  function shock() {
    const c = tierColor(state.tier), n = quality === 0 ? 4 : quality === 1 ? 6 : 8;
    for (let i = 0; i < n; i++) { const a = Math.PI * (.1 + i / Math.max(1, n - 1) * .8); addBurst(screenX + Math.cos(a) * .26, state.y - .28 + Math.sin(a) * .12, .12, .35, .035, a, c, .66, .24, 1); }
  }

  if (atlas && atlas.texture) {
    const spriteGeo = new THREE.PlaneGeometry(Math.max(.1, finite(atlas.worldWidth, 2.1)), Math.max(.1, finite(atlas.worldHeight, 1.25)));
    const spriteMat = transparent(new THREE.MeshBasicMaterial({ map: atlas.texture, transparent: true, alphaTest: .02, side: THREE.DoubleSide }), false);
    sprite = new THREE.Mesh(spriteGeo, spriteMat); sprite.frustumCulled = false; group.add(sprite);
    scarfMat = scarfMaterial(); scarf = new THREE.Mesh(makeScarfGeometry(), scarfMat); scarf.frustumCulled = false; scarf.renderOrder = 1; group.add(scarf);
    // Two fading echoes of the scooter smear a fast flip into an arc.
    for (const opacity of [.13, .26]) { const m = new THREE.Mesh(spriteGeo, transparent(new THREE.MeshBasicMaterial({ map: atlas.texture, transparent: true, opacity, side: THREE.DoubleSide }), false)); m.frustumCulled = false; m.visible = false; m.renderOrder = -1; ghosts.push(m); }
    effectsMesh = makeEffectsMesh(); if (scene) scene.add(effectsMesh);
    for (const m of ghosts) group.add(m);
    setPose('cruise');
    for (let tail = 0; tail < 2; tail++) for (let i = 0; i < SCARF_NODES; i++) { const n = tail * SCARF_NODES + i; scarfX[n] = scarfPX[n] = scarfAnchor[0] - i * .105; scarfY[n] = scarfPY[n] = scarfAnchor[1] + (tail ? -.02 : .04) * i; }
  }
  if (scene) scene.add(group);

  // Curl up while tumbling, reach for the roof when the scooter comes round level.
  function airPose() {
    const turn = state.flipAngle / TAU % 1;
    if (state.held) return 'glide';
    if (turn > .16 && turn < .80) return 'tuck';
    if (state.vy < 0 && turn >= .80) return 'crouch';
    return state.vy > 4 ? 'boost' : state.vy < -10 ? 'dive' : 'cruise';
  }

  function updateScarf(dt, speed, rotation) {
    // Wind belongs to the sky, so it is turned into the scooter's own frame.
    const gx = -(26 + speed * 3), gy = clamp(-state.vy * 1.6, -22, 22), wc = Math.cos(rotation), ws = Math.sin(rotation), wx = gx * wc + gy * ws, wy = -gx * ws + gy * wc;
    scarfAccumulator += dt; let steps = 0;
    while (scarfAccumulator >= FIXED_STEP && steps++ < 12) {
      scarfAccumulator -= FIXED_STEP;
      for (let tail = 0; tail < 2; tail++) {
        const base = tail * SCARF_NODES; scarfX[base] = neckX; scarfY[base] = neckY;
        for (let i = 1; i < SCARF_NODES; i++) {
          const n = base + i, ox = scarfX[n], oy = scarfY[n], damp = .955 - i * .003;
          scarfX[n] += (scarfX[n] - scarfPX[n]) * damp + wx * FIXED_STEP * FIXED_STEP;
          scarfY[n] += (scarfY[n] - scarfPY[n]) * damp + (wy + (tail ? -.28 : .12)) * FIXED_STEP * FIXED_STEP;
          scarfPX[n] = ox; scarfPY[n] = oy; scarfX[n] = clamp(scarfX[n], -4.5, 1.5); scarfY[n] = clamp(scarfY[n], -2.5, 2.5);
        }
        for (let pass = 0; pass < 2; pass++) {
          scarfX[base] = neckX; scarfY[base] = neckY;
          for (let i = 1; i < SCARF_NODES; i++) {
            const a = base + i - 1, b = base + i, dx = scarfX[b] - scarfX[a], dy = scarfY[b] - scarfY[a], len = Math.max(.0001, Math.hypot(dx, dy));
            const correction = (len - (.105 + i * .005)) / len * .72;
            scarfX[b] -= dx * correction; scarfY[b] -= dy * correction;
          }
        }
      }
    }
    if (!scarf) return;
    const p = scarf.geometry.attributes.position.array; let v = 0;
    for (let tail = 0; tail < 2; tail++) for (let i = 0; i < SCARF_NODES; i++) {
      const n = tail * SCARF_NODES + i, nx = i ? scarfX[n] - scarfX[n - 1] : scarfX[n + 1] - scarfX[n], ny = i ? scarfY[n] - scarfY[n - 1] : scarfY[n + 1] - scarfY[n], len = Math.max(.0001, Math.hypot(nx, ny)), half = .08 * (1 - i / (SCARF_NODES - 1)) + .012, ox = -ny / len * half, oy = nx / len * half;
      p[v * 3] = scarfX[n] + ox; p[v * 3 + 1] = scarfY[n] + oy; p[v * 3 + 2] = -.24; v++; p[v * 3] = scarfX[n] - ox; p[v * 3 + 1] = scarfY[n] - oy; p[v * 3 + 2] = -.24; v++;
    }
    scarf.geometry.attributes.position.needsUpdate = true;
  }

  function updateEffects(dt, speed, rotation, px, py) {
    effects.count = 0; const c = tierColor(state.tier);
    rotate(lightAnchor[0] + .62, lightAnchor[1], rotation, out); const head = state.night > .04 ? .16 + state.night * .27 : .03;
    if (head > .05 && state.grounded) addEffect(px + out[0], py + out[1], .02, 1.45 + lightPulse * .25, .22, rotation, HEADLIGHT_COLOR, head);
    for (let i = 0; i < 2; i++) { rotate(finite(pads[i] && pads[i][0], i ? .42 : -.42), finite(pads[i] && pads[i][1], -.36), rotation, out2); addEffect(px + out2[0], py + out2[1], -.06, .42 + padPulse * .18, .11 + padPulse * .08, 0, c, .25 + padPulse * .32); }
    if (speed > 18 && quality > 0) for (let i = 0; i < (quality === 1 ? 2 : 4); i++) addEffect(px - .7 - i * .22, py + (i - 1.5) * .22, -.02, .28 + speed * .01, .018, 0, c, .24, 1);
    for (let i = 0; i < burst.count; i++) {
      burst.life[i] -= dt; if (burst.life[i] <= 0) continue;
      const f = burst.life[i] / burst.max[i]; burstColor[0] = burst.r[i]; burstColor[1] = burst.g[i]; burstColor[2] = burst.b[i]; addEffect(burst.x[i], burst.y[i], burst.z[i], burst.sx[i], burst.sy[i], burst.rot[i], burstColor, burst.alpha[i] * f, burst.kind[i]);
    }
    if (!effectsMesh) return;
    const a = effectsMesh.geometry.attributes, off = a.instanceOffset.array, sc = a.instanceScale.array, ro = a.instanceRotation.array, co = a.instanceColor.array, al = a.instanceAlpha.array, ki = a.instanceKind.array;
    for (let i = 0; i < effects.count; i++) { off[i * 3] = effects.x[i]; off[i * 3 + 1] = effects.y[i]; off[i * 3 + 2] = effects.z[i]; sc[i * 2] = effects.sx[i]; sc[i * 2 + 1] = effects.sy[i]; ro[i] = effects.rot[i]; co[i * 3] = effects.r[i]; co[i * 3 + 1] = effects.g[i]; co[i * 3 + 2] = effects.b[i]; al[i] = effects.alpha[i]; ki[i] = effects.kind[i]; }
    effectsMesh.count = effects.count;
    for (const key of EFFECT_ATTRIBUTES) a[key].needsUpdate = true;
  }

  function update(next = state, dt = 0) {
    if (disposed) return;
    const d = clamp(finite(dt), 0, MAX_DT);
    state.y = finite(next.y, state.y); state.vy = finite(next.vy, state.vy); state.grounded = !!next.grounded; state.held = !!next.held; state.flipAngle = finite(next.flipAngle, state.flipAngle); state.speed = Math.max(0, finite(next.speed, state.speed)); state.forwardBonus = finite(next.forwardBonus, 0); state.airTime = Math.max(0, finite(next.airTime, 0)); state.tier = finite(next.tier, 0); state.energy = clamp(finite(next.energy, state.energy), 0, 1); state.night = clamp(finite(next.night, 0), 0, 1); state.time = finite(next.time, state.time) + d;
    if (!flip.initialized) { flip.previous = state.flipAngle; flip.initialized = true; }
    if (!state.grounded) { let delta = state.flipAngle - flip.previous; while (delta < 0) delta += TAU; while (delta >= TAU) delta -= TAU; if (delta <= Math.PI) flip.accumulated += delta; flip.previous = state.flipAngle; }
    else flip.previous = state.flipAngle;
    const desired = pose.name === 'crash' && accent.time < .3 ? 'crash' : pose.name === 'land' && pose.timer < .12 ? 'land' : state.grounded ? (cheerTime > 0 && accent.time > .12 ? 'cheer' : 'cruise') : airPose();
    const actionLock = (pose.name === 'boost' && accent.time < .12) || (pose.name === 'land' && pose.timer < .12) || (pose.name === 'crash' && accent.time < .3);
    if (desired !== pose.name && !actionLock) setPose(desired, desired === 'boost' ? 'boost' : 'clean');
    pose.timer += d; accent.time += d; cheerTime = Math.max(0, cheerTime - d);
    stepSpring(spring, 'squash', 'squashV', actionAccent(accent.kind, accent.time), 13, d);
    stepSpring(spring, 'pitch', 'pitchV', state.grounded ? 0 : clamp(state.vy * .018, -.28, .25), 8, d);
    stepSpring(spring, 'bob', 'bobV', Math.sin(state.time * (state.grounded ? 5.5 : 4.1)) * (state.grounded ? .018 : .04), 7, d);
    // In the air the turn is exactly the angle being judged. On the roof whatever
    // is left rocks out like a boat, carrying the speed it landed with.
    if (state.grounded) {
      for (let left = d; left > 0; left -= FIXED_STEP) { const h = Math.min(left, FIXED_STEP); spring.turnV += (-ROCK * ROCK * spring.turn - 2 * .34 * ROCK * spring.turnV) * h; spring.turn += spring.turnV * h; }
      rate = 0;
    } else { if (d > 0) rate = (flip.accumulated - spring.turn) / d; spring.turn = flip.accumulated; }
    const turn = spring.turn, flat = trick === 'roll' || trick === 'whirl', part = ((turn / TAU) % 1 + 1) % 1, view = Math.round(part * 8) % 8;
    let angle = spring.pitch;
    if (!flat) angle += trick === 'front' ? -turn : turn;
    else if (state.grounded) angle += Math.sin(turn) * .5;
    else angle += trick === 'roll' ? Math.sin(turn) * .30 : Math.sin(turn) * .16;
    showCell(flat && view && atlas && atlas.tricks ? trick + view : pose.name);
    neckX = scarfAnchor[0] * (trick === 'whirl' ? Math.cos(turn) : 1); neckY = trick === 'roll' ? CENTRE + (scarfAnchor[1] - CENTRE) * Math.cos(turn) : scarfAnchor[1];
    // Turn about the middle of rider and scooter together, not the hover pads.
    const c = Math.cos(angle), s = Math.sin(angle), hop = flat && !state.grounded ? Math.sin(part * Math.PI) * .18 : 0;
    group.position.x = finite(screenX) + s * CENTRE; group.position.y = state.y + spring.bob + CENTRE - c * CENTRE + hop; group.position.z = 0; group.rotation.z = finite(angle);
    const stretch = clamp(1 + spring.squash + (state.vy > 5 ? .08 : 0) - (state.vy < -8 ? .05 : 0), .82, 1.12); group.scale.set(1 / stretch, stretch, 1);
    const smear = !flat && !state.grounded && quality > 0 ? clamp((rate - 5) / 5, 0, 1) : 0;
    for (let i = 0; i < ghosts.length; i++) {
      const m = ghosts[i], lag = (trick === 'front' ? 1 : -1) * rate * (.052 - i * .025) * smear, gc = Math.cos(lag), gs = Math.sin(lag), oy = sprite.position.y - CENTRE;
      m.visible = smear > .05; if (m.material.map !== sprite.material.map) m.material.map = sprite.material.map;
      m.position.x = -gs * oy; m.position.y = CENTRE + gc * oy; m.rotation.z = lag;
    }
    padPulse = Math.max(0, padPulse - d * 2.8); lightPulse = Math.max(0, lightPulse - d * 4);
    updateScarf(d, state.speed, angle); updateEffects(d, state.speed + state.forwardBonus, angle, group.position.x, group.position.y);
    if (scarfMat) scarfMat.uniforms.uEnergy.value = state.energy;
  }

  function boost(next = 'back') { trick = next; flip.accumulated = 0; spring.turn = 0; spring.turnV = 0; setPose('boost', 'boost'); padPulse = 1; lightPulse = 1; shock(); }
  // A lantern or a second hop keeps the turn going, so nothing about the flip resets.
  function bounce() { setPose('boost', 'boost'); padPulse = 1; lightPulse = 1; shock(); }
  function spark() { for (let i = 0; i < 2; i++) addBurst(screenX - .1 - Math.random() * .5, state.y - .30 + Math.random() * .16, .1, .05 + Math.random() * .16, .03, 2.6 + Math.random() * .8, Math.random() < .5 ? [1, .85, .45] : [.55, .95, 1], .95, .22, 1); }
  function land(kind = 'clean', impact = 0) {
    const k = String(kind).toLowerCase(), perfect = k === 'perfect'; setPose('land', perfect ? 'perfect' : 'clean'); cheerTime = perfect ? .55 : 0; padPulse = perfect ? 1 : .65; dust(impact, perfect); 
    const over = flip.accumulated - Math.round(flip.accumulated / TAU) * TAU; spring.turn = over; spring.turnV = clamp(rate * .55, 0, 5.5) * (perfect ? .8 : 1); flip.accumulated = 0;
  }
  function chain(tier = 0, dropped = false) {
    state.tier = finite(tier); accent.kind = 'chain'; accent.time = 0; padPulse = Math.max(padPulse, .6);
    if (!dropped) { const c = tierColor(state.tier), n = quality === 0 ? 3 : quality === 1 ? 5 : 8; for (let i = 0; i < n; i++) addBurst(screenX + (i - n * .5) * .1, state.y + .4 + (i % 3) * .08, .09, .035, .14, i * .4, c, .7, .45, 0); }
  }
  function nearMiss() { accent.kind = 'nearMiss'; accent.time = 0; lightPulse = .6; }
  function crash() { trick = 'back'; setPose('crash', 'crash'); accent.time = 0; dust(12, false); }
  function reset() {
    Object.assign(state, { y: 0, vy: 0, grounded: true, held: false, flipAngle: 0, speed: 8, forwardBonus: 0, airTime: 0, tier: 0, energy: .5, night: 0, time: 0 });
    Object.assign(spring, { squash: 0, squashV: 0, pitch: 0, pitchV: 0, bob: 0, bobV: 0, turn: 0, turnV: 0 }); trick = 'back'; rate = 0; flip.previous = 0; flip.accumulated = 0; flip.initialized = false; pose.name = ''; pose.timer = 0; accent.kind = ''; accent.time = 99; burst.count = 0; if (effectsMesh) effectsMesh.count = 0; if (sprite) setPose('cruise');
  }
  function setQuality(level) { quality = clamp(Math.round(finite(level)), 0, 2); if (scarf) scarf.visible = quality > 0; }
  function dispose() {
    if (disposed) return; disposed = true; if (scene) { if (effectsMesh) scene.remove(effectsMesh); scene.remove(group); }
    for (const m of [sprite, scarf, effectsMesh, ...ghosts]) { if (!m) continue; if (m.geometry && m.geometry.dispose) m.geometry.dispose(); if (m.material && m.material.dispose) m.material.dispose(); }
  }
  return { group, update, boost, bounce, spark, land, chain, nearMiss, crash, reset, setQuality, dispose };
}




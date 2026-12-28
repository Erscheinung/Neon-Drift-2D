import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../courier.js', import.meta.url), 'utf8')
  .replace(/^import[^;]+;\s*/m, '')
  .replace(/export function /g, 'function ')
  .replace(/export const /g, 'const ');

class Attribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.needsUpdate = false; }
}
class Geometry {
  constructor() { this.attributes = {}; this.index = null; this.disposed = false; }
  setAttribute(name, value) { this.attributes[name] = value; return this; }
  setIndex(value) { this.index = value; return this; }
  dispose() { this.disposed = true; }
}
class PlaneGeometry extends Geometry {
  constructor() { super(); this.setAttribute('position', new Attribute(new Float32Array(12), 3)); this.setAttribute('uv', new Attribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2)); }
}
class Material { constructor(opts = {}) { Object.assign(this, opts); this.uniforms = opts.uniforms || {}; } dispose() { this.disposed = true; } }
class Object3D {
  constructor() { this.children = []; this.position = { x: 0, y: 0, z: 0 }; this.rotation = { z: 0 }; this.scale = { set: (x, y, z) => { this.scale.x = x; this.scale.y = y; this.scale.z = z; } }; this.visible = true; }
  add(child) { this.children.push(child); }
}
class Group extends Object3D {}
class Mesh extends Object3D { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; } }
class InstancedMesh extends Mesh { constructor(geometry, material, maxCount) { super(geometry, material); this.maxCount = maxCount; this.count = maxCount; } }
class Scene { constructor() { this.children = []; } add(o) { this.children.push(o); } remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); } }

const fakeThree = {
  Group, Mesh, InstancedMesh, PlaneGeometry, BufferGeometry: Geometry,
  BufferAttribute: Attribute, InstancedBufferAttribute: Attribute,
  MeshBasicMaterial: Material, ShaderMaterial: Material,
  DoubleSide: 2, AdditiveBlending: 3, NormalBlending: 4,
};
const context = { THREE: fakeThree, Math, Float32Array, Uint16Array, Uint32Array, Number, Object, Array, console };
vm.createContext(context);
vm.runInContext(`${source}\nthis.api = { createCourier, criticallyDampedStep, actionAccent };`, context);
const { createCourier, criticallyDampedStep, actionAccent } = context.api;

function finiteArray(array) {
  for (const value of array) assert.ok(Number.isFinite(value), `non-finite value ${value}`);
}

{
  let value = 1, velocity = 0;
  for (let i = 0; i < 120; i++) [value, velocity] = criticallyDampedStep(value, velocity, 0, 8, 1 / 60);
  assert.ok(Math.abs(value) < 1e-3, `spring did not settle: ${value}`);
  assert.ok(Math.abs(velocity) < 1e-2, `spring velocity did not settle: ${velocity}`);
  const still = criticallyDampedStep(value, velocity, 0, 8, 0);
  assert.equal(still[0], value);
  assert.equal(still[1], velocity);
}

assert.equal(actionAccent('boost', 1 / 60), -0.06);
assert.ok(Math.abs(actionAccent('boost', 2 / 60) - 0.01) < 1e-12);
assert.equal(actionAccent('boost', 11 / 60), 0);
for (const [kind, settle] of [['boost', 10 / 60], ['perfect', 11 / 60], ['clean', 9 / 60]]) {
  let peak = 0;
  for (let t = 0; t <= settle; t += 1 / 120) peak = Math.min(peak, actionAccent(kind, t));
  assert.ok(peak < -0.045, `${kind} lacks compression accent`);
  assert.equal(actionAccent(kind, settle + 1 / 120), 0, `${kind} did not settle`);
}

const atlas = {
  texture: {}, worldWidth: 2.1, worldHeight: 1.25,
  scarfAnchor: [-0.76, 0.16], exhaustAnchor: [-0.83, -0.1], headlight: [0.95, 0.02], pads: [[-0.42, -0.36], [0.42, -0.36]],
  cells: Object.fromEntries(['cruise', 'crouch', 'boost', 'tuck', 'glide', 'dive', 'land', 'cheer'].map(name => [name, { u0: 0, v0: 0, u1: 1, v1: 1 }])),
};
const scene = new Scene();
const courier = createCourier({ scene, atlas, screenX: -3 });
assert.equal(courier.group.children.length, 4, 'sprite, scarf and two motion echoes');
assert.equal(scene.children.length, 2, 'pooled effects and the rider group');
const pivotSprite = courier.group.children[0];
assert.equal(pivotSprite.position.x, 0, 'atlas sprite uses the shared pivot');
assert.equal(pivotSprite.position.y, 0, 'atlas sprite uses the shared pivot');
// A short 0.6 radian (about 34 degree) landing must settle locally. It must
// never manufacture a whole extra turn when the game's collision reset arrives.
const landingProbe = createCourier({ scene: new Scene(), atlas, screenX: -3 });
landingProbe.update({ y: 1, vy: -2, grounded: false, flipAngle: 0.6, speed: 8 }, 0);
landingProbe.land('clean', -8);
for (let i = 0; i < 15; i++) landingProbe.update({ y: 1, vy: 0, grounded: true, flipAngle: 0, speed: 8 }, 1 / 60);
assert.ok(Math.abs(landingProbe.group.rotation.z) < 0.25, '34 degree landing spun into a full turn');
landingProbe.dispose();

// The angle on screen is the angle being judged, turned about the centre of mass.
const flips = createCourier({ scene: new Scene(), atlas, screenX: -3 });
for (const [trick, sign] of [['back', 1], ['front', -1]]) {
  flips.reset(); flips.update({ y: 1, vy: 0, grounded: true, speed: 8 }, 1 / 60); flips.boost(trick);
  for (let i = 1; i <= 30; i++) flips.update({ y: 1, vy: 0, grounded: false, flipAngle: i * Math.PI / 30, speed: 8 }, 1 / 60);
  assert.ok(Math.abs(flips.group.rotation.z - sign * Math.PI) < 0.05, `${trick} is not upside down at half a turn`);
  assert.ok(flips.group.position.y > 1.7, 'pivot should rise so the rider turns in place');
  flips.land('perfect', -10);
  let rock = 0; for (let i = 0; i < 90; i++) { flips.update({ y: 1, vy: 0, grounded: true, flipAngle: 0, speed: 8 }, 1 / 60); if (i > 60) rock = Math.max(rock, Math.abs(flips.group.rotation.z)); }
  assert.ok(rock < 0.05, 'landing rock did not settle');
}
flips.dispose();
const lengths = new Map();
for (let frame = 0; frame < 60 * 120; frame++) {
  const t = frame / 120;
  const airborne = frame % 90 < 65;
  const flipAngle = (t * Math.PI * 3.2) % (Math.PI * 2);
  if (frame % 90 === 0) courier.boost();
  if (frame % 90 === 65) courier.land(frame % 180 === 65 ? 'perfect' : 'clean', -10);
  if (frame % 240 === 0) courier.chain(frame % 480 ? 3 : 5, false);
  courier.update({ y: 1 + Math.sin(t) * .4, vy: airborne ? Math.sin(t * 4) * 10 : 0, grounded: !airborne, held: frame % 170 < 50, flipAngle, speed: 8 + (frame % 80), forwardBonus: frame % 90 === 0 ? 4.5 : 0, airTime: airborne ? .3 : 0, tier: frame % 600 < 300 ? 1 : 5, energy: .7, night: .8, time: t }, 1 / 120);
  for (const mesh of scene.children) for (const [attrName, attr] of Object.entries(mesh.geometry?.attributes || {})) {
    finiteArray(attr.array);
    const key = `${scene.children.indexOf(mesh)}:${attrName}`;
    if (!lengths.has(key)) lengths.set(key, attr.array.length); else assert.equal(attr.array.length, lengths.get(key), 'buffer grew during simulation');
  }
}
const scarf = courier.group.children.find(mesh => mesh.geometry?.index && mesh.geometry?.attributes?.uv);
assert.ok(scarf, 'scarf mesh was not created');
assert.equal(scarf.geometry.attributes.position.array.length, 9 * 2 * 2 * 3, 'two 9-node scarf ribbons are pooled');
for (const value of scarf.geometry.attributes.position.array) assert.ok(Math.abs(value) < 10, 'scarf escaped bounds');

// The first 120 Hz step after a wind change should leave the tip visibly
// behind the base, while the 100 ms window remains finite and bounded.
const lagProbe = createCourier({ scene: new Scene(), atlas, screenX: -3 });
lagProbe.update({ y: 1, vy: 0, grounded: true, speed: 8 }, 0);
const lagScarf = lagProbe.group.children.find(mesh => mesh.geometry?.index && mesh.geometry?.attributes?.uv);
const tipIndex = (8 * 2) * 3;
const beforeTip = [lagScarf.geometry.attributes.position.array[tipIndex], lagScarf.geometry.attributes.position.array[tipIndex + 1]];
lagProbe.update({ y: 1, vy: 0, grounded: true, speed: 30 }, 1 / 120);
const afterOneStep = [lagScarf.geometry.attributes.position.array[tipIndex], lagScarf.geometry.attributes.position.array[tipIndex + 1]];
assert.ok(Math.hypot(afterOneStep[0] - beforeTip[0], afterOneStep[1] - beforeTip[1]) < 0.12, 'scarf tip has no short lag');
for (let i = 0; i < 11; i++) lagProbe.update({ y: 1, vy: 0, grounded: true, speed: 30 }, 1 / 120);
finiteArray(lagScarf.geometry.attributes.position.array);
lagProbe.dispose();

const empty = createCourier({ scene: new Scene(), atlas: null, screenX: -3 });
empty.update({ y: 2, vy: 3, grounded: false, flipAngle: 1, speed: 20 }, 0.1);
empty.boost(); empty.land('hop', -4); empty.nearMiss(); empty.crash(); empty.reset(); empty.setQuality(0); empty.dispose();
courier.dispose();
console.log('courier tests passed', { sceneChildrenAfterDispose: scene.children.length });

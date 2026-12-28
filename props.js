// ============================================================
// PROPS: hazards, letters and paper birds, all from one painted sheet.
// ============================================================
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { GRADE, loadTexture, world } from './city.js';

const quad = new THREE.PlaneGeometry(1, 1);
const PREMULT = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const VERT = `varying vec2 vUv, vQ, vP; uniform vec2 uCell; uniform float uAspect; void main() { vQ = uv - .5; vUv = (uCell + uv) / vec2(4., 2.); vec4 q = projectionMatrix * modelViewMatrix * vec4(position, 1.); vP = q.xy / q.w * vec2(uAspect, 1.); gl_Position = q; }`;
const PAINT = `${GRADE} uniform sampler2D map; uniform float uGlow; varying vec2 vUv, vQ, vP;
  void main() { vec4 a = texture2D(map, vUv); vec3 c = mix(duskGrade(a.rgb), mix(moonlit(a.rgb), a.rgb, uGlow), uNight); gl_FragColor = vec4(c * a.a, a.a); }`;
const SOFT = `uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv, vQ, vP; void main() { float g = exp(-dot(vQ, vQ) * 26.) * smoothstep(.5, .35, length(vQ)) * uAlpha; gl_FragColor = vec4(uColor * g, g * .15); }`;
// A live arc: white core, coral sheath, and a jitter that never leaves the beam.
const ARC = `uniform float uTime, uPower, uSeed; varying vec2 vUv, vQ, vP; float h(float n) { return fract(sin(n) * 43758.5); }
  void main() { float y = vQ.y * 9., t = floor(uTime * 22.), a = mix(h(floor(y) + t + uSeed), h(floor(y) + 1. + t + uSeed), fract(y)) - .5;
    float d = abs(vQ.x + a * .16 * (1. - 4. * vQ.y * vQ.y)), core = smoothstep(.055, .012, d), air = exp(-d * 15.) * .75, ends = smoothstep(.5, .46, abs(vQ.y));
    float flick = uPower < .9 ? step(.45, h(t * 1.7 + uSeed)) : 1.; vec3 c = vec3(1., .34, .40) * air + vec3(1., .92, .86) * core; float k = uPower * flick * ends; gl_FragColor = vec4(c * k, clamp(core + air * .3, 0., 1.) * k); }`;

export async function createProps(scene, base = './assets/city/') {
  const [map, ship] = await Promise.all([loadTexture(base + 'props.webp'), loadTexture(base + 'ship.webp')]);
  const material = (frag, uniforms) => new THREE.ShaderMaterial({ ...PREMULT, vertexShader: VERT, fragmentShader: frag, uniforms: { ...world, uCell: { value: new THREE.Vector2() }, ...uniforms } });
  const mesh = (mat, size, order) => { const m = new THREE.Mesh(quad, mat); m.scale.set(size, size, 1); m.renderOrder = order; m.frustumCulled = false; return m; };
  const paint = (col, row, size, order, glow = .6) => { const m = mesh(material(PAINT, { map: { value: map }, uGlow: { value: glow } }), size, order); m.material.uniforms.uCell.value.set(col, 1 - row); return m; };
  const soft = (color, size, alpha, order) => mesh(material(SOFT, { uColor: { value: new THREE.Color().setHex(color, THREE.LinearSRGBColorSpace) }, uAlpha: { value: alpha } }), size, order);

  const birds = Array.from({ length: 6 }, () => { const m = paint(2, 1, .8, 25, .8); m.visible = false; scene.add(m); return { m, t: 9, x: 0, y: 0, vx: 0, vy: 0 }; });
  let nextBird = 0;

  return {
    ship, sheet: map,
    drone() { const g = new THREE.Group(), body = paint(0, 0, 1.55, 28, .75), eye = soft(0xffa63c, 1.2, .8, 29); body.scale.x = -1.55; eye.position.set(-.33, -.03, 0); g.add(body, eye); g.userData = { body, eye }; return g; },
    // The rider only ever meets drones head on, so they always face left.
    drawDrone(g, time, phase, alert) { const { body, eye } = g.userData; body.material.uniforms.uCell.value.x = alert ? 1 : 0; body.rotation.z = Math.sin(time * 3 + phase) * .05; eye.material.uniforms.uAlpha.value = (alert ? 1.2 : .55) + Math.sin(time * 9 + phase) * .15; },
    gate(height, sweeping) {
      const g = new THREE.Group(), arc = mesh(material(ARC, { uPower: { value: 1 }, uSeed: { value: sweeping ? 5 : 1 } }), 1, 27), top = paint(2, 0, 1.0, 28, .7), low = paint(3, 0, 1.0, 28, .7);
      arc.scale.set(1.0, height, 1); top.position.y = height / 2 + .32; low.position.y = -height / 2 - .02; g.add(arc, top, low); g.userData = { arc }; return g;
    },
    drawGate(g, time, power) { const a = g.userData.arc; a.visible = power > 0; a.material.uniforms.uPower.value = power; },
    letter() { const g = new THREE.Group(), halo = soft(0xffc07a, 1.9, .5, 25), card = paint(0, 1, 1.25, 26, 1); g.add(halo, card); g.userData = { card }; return g; },
    drawLetter(g, time, phase) { const c = g.userData.card, s = Math.cos(time * 2.4 + phase); c.scale.x = 1.25 * (Math.abs(s) * .75 + .25) * (s < 0 ? -1 : 1); c.rotation.z = Math.sin(time * 1.3 + phase) * .12; },
    startle(x, y) { for (let i = 0; i < 3; i++) { const b = birds[nextBird++ % birds.length]; b.t = -i * .07; b.x = x - .4 + i * .35; b.y = y + .25; b.vx = 2.5 + i * 1.1; b.vy = 4.2 + (i % 2) * 1.6; } },
    reset() { for (const b of birds) { b.t = 9; b.m.visible = false; } },
    update(dt, moved) { for (const b of birds) { if (b.t > 3) { b.m.visible = false; continue; } b.t += dt; if (b.t < 0) continue; b.x += b.vx * dt - moved; b.y += b.vy * dt; b.vy += 1.2 * dt; b.m.visible = true; b.m.position.set(b.x, b.y, 0); b.m.rotation.z = .3; b.m.material.uniforms.uCell.value.x = Math.sin(b.t * 26) > 0 ? 2 : 3; } },
  };
}

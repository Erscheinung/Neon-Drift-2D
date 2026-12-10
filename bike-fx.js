// ============================================================
// BIKE FX: extra detail for the hover bike, layered on the original
// hexagon wireframe without changing its silhouette.
// ------------------------------------------------------------
//   - Wheel spokes that spin with speed
//   - Headlight wash ahead of the nose (brighter while boosting)
//   - Blinking magenta tail light
//   - Hover underglow that stretches and fades with air time
//   - Boost afterimages: pooled ghost outlines left behind in world space
//
// Usage (see game.js):
//   const fx = addBikeDetails(bikeGroup, scene, makeGlowMaterial);
//   spawnAfterimages(fx, bikeGroup);            // on boost
//   updateBikeFx(fx, { delta, t, speed, airTime, boosting });
//
// TODO(you): tint the afterimages with the current zone's bike colour.
// TODO(you): add a short headlight flicker when fuel runs low.
// ============================================================

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';

const WHEELS = [[-0.4, -0.3], [0.4, -0.3]];
const SPOKE_RADIUS = 0.17;
const GHOST_COUNT = 3;
const GHOST_FADE = 1.8;      // opacity lost per second
const TAIL_BLINK = 0.8;      // seconds between tail-light blinks

export function addBikeDetails(bike, scene, makeGlowMaterial) {
  // Spokes: one shared geometry, three spokes (six radii) per wheel.
  const spokeVerts = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    spokeVerts.push(Math.cos(a) * SPOKE_RADIUS, Math.sin(a) * SPOKE_RADIUS, 0.01,
                   -Math.cos(a) * SPOKE_RADIUS, -Math.sin(a) * SPOKE_RADIUS, 0.01);
  }
  const spokeGeo = new THREE.BufferGeometry();
  spokeGeo.setAttribute('position', new THREE.Float32BufferAttribute(spokeVerts, 3));
  const spokeMat = new THREE.LineBasicMaterial({ color: 0x9ef6ff, transparent: true, opacity: 0.7 });
  const spokes = WHEELS.map(([x, y]) => {
    const s = new THREE.LineSegments(spokeGeo, spokeMat);
    s.position.set(x, y, 0);
    bike.add(s);
    return s;
  });

  // Headlight: a stretched soft glow just ahead of the nose.
  const headlight = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.7), makeGlowMaterial(0x7ff6ff, 0.12));
  headlight.position.set(1.9, -0.02, -0.12);
  bike.add(headlight);

  // Tail light: small magenta glow at the rear edge.
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), makeGlowMaterial(0xff2bd6, 0.3));
  tail.position.set(-0.82, 0.1, 0.02);
  bike.add(tail);

  // Afterimages live in the scene (world space) so they trail behind the bike.
  const bodyGeo = bike.children[0].geometry; // the hexagon body outline
  const ghosts = [];
  for (let i = 0; i < GHOST_COUNT; i++) {
    const mat = new THREE.LineBasicMaterial({ color: i % 2 ? 0xff2bd6 : 0x00ffff, transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.LineLoop(bodyGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    ghosts.push({ mesh, mat });
  }

  return { spokes, headlight, tail, ghosts, underglow: bike.userData.groundGlow, boostGlow: 0 };
}

// Drop the ghost outlines at the bike's current pose, staggered backwards.
export function spawnAfterimages(fx, bike) {
  fx.boostGlow = 1;
  fx.ghosts.forEach((g, i) => {
    g.mesh.position.set(bike.position.x - 0.2 * (i + 1), bike.position.y - 0.05 * (i + 1), bike.position.z - 0.05);
    g.mesh.rotation.z = bike.rotation.z;
    g.mat.opacity = 0.55 - i * 0.13;
    g.mesh.visible = true;
  });
}

export function updateBikeFx(fx, { delta, t, speed, airTime }) {
  // Spokes: a readable visual spin rate (true rolling speed would alias).
  const spin = Math.min(18, 2 + speed * 0.5) * delta;
  for (const s of fx.spokes) s.rotation.z -= spin;

  // Headlight brightens on boost, then settles.
  fx.boostGlow = Math.max(0, fx.boostGlow - delta * 2.5);
  fx.headlight.material.uniforms.opacity.value = 0.12 + 0.25 * fx.boostGlow;

  // Tail light: short bright blink, dim otherwise.
  fx.tail.material.uniforms.opacity.value = (t % TAIL_BLINK) < 0.1 ? 0.95 : 0.3;

  // Underglow stretches and fades as the bike leaves the deck.
  if (fx.underglow) {
    const air = Math.min(1, airTime);
    fx.underglow.scale.set(1 + air * 0.6, 1 + air * 0.4, 1);
    fx.underglow.material.uniforms.opacity.value = 0.25 * (1 - air * 0.6);
  }

  // Afterimages drift back with the world and fade out.
  for (const g of fx.ghosts) {
    if (!g.mesh.visible) continue;
    g.mesh.position.x -= speed * 0.6 * delta;
    g.mat.opacity -= GHOST_FADE * delta;
    if (g.mat.opacity <= 0) g.mesh.visible = false;
  }
}

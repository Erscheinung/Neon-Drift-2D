// "Ride", written in neon and hung under the first roof. It is part of the street:
// it swings when the courier lands, flares on each hop, and rolls away when the run starts.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js';
import { loadTexture, world } from './city.js';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
// Red holds the letters, green a wide blur of them.
const FRAG = `uniform sampler2D map; uniform float uPower, uFlare, uAlpha; varying vec2 vUv;
  void main() { vec2 t = pow(texture2D(map, vUv).rg, vec2(1. / 2.2)); float ink = smoothstep(.35, .65, t.r), edge = smoothstep(.05, .5, t.r);
    vec3 unlit = vec3(.46, .34, .50), lit = mix(vec3(1., .80, .72), vec3(1., .97, .89), smoothstep(.5, 1., t.r));
    vec3 c = mix(unlit, lit, uPower) * ink + vec3(1., .30, .52) * (edge * (1. - ink) * .9 + t.g * (.62 + .5 * uFlare)) * uPower;
    float a = clamp(ink + edge * .8 + t.g * .70, 0., 1.);
    gl_FragColor = vec4(c + vec3(.07, .02, .13) * a * (1. - ink), a) * uAlpha; }`;
const CORD = `uniform float uAlpha; varying vec2 vUv; void main() { float k = smoothstep(0., .3, vUv.x) * smoothstep(1., .7, vUv.x) * uAlpha; gl_FragColor = vec4(vec3(.20, .11, .22) * k, k * .9); }`;

export async function createMarquee(scene, base = './assets/city/') {
  const map = await loadTexture(base + 'ride-sign.webp'), aspect = map.image.width / map.image.height, still = matchMedia('(prefers-reduced-motion: reduce)');
  const mat = (frag, uniforms) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: VERT, fragmentShader: frag, uniforms });
  const alpha = { value: 1 }, u = { map: { value: map }, uPower: { value: 0 }, uFlare: { value: 0 }, uAlpha: alpha };
  const quad = new THREE.PlaneGeometry(1, 1), group = new THREE.Group(), word = new THREE.Mesh(quad, mat(FRAG, u)), cords = [0, 1].map(() => new THREE.Mesh(quad, mat(CORD, { uAlpha: alpha })));
  word.renderOrder = 26; for (const c of cords) c.renderOrder = 18; group.add(...cords, word); group.visible = false; scene.add(group);
  let swing = 0, speed = 0, age = 0, gone = 0;
  return {
    kick(v) { speed += v; }, flare() { u.uFlare.value = 1; },
    // x, y: where it hangs from. width and drop follow the screen, so it always sits clear and centred.
    update(dt, { on, x, y, width, drop }) {
      gone = on ? 0 : gone + dt; group.visible = on || gone < .5; if (!group.visible) { age = 0; return; }
      const h = Math.min(dt, .033); age += dt; alpha.value = Math.max(0, 1 - gone * 2);
      if (!still.matches) { speed += (-swing * 20 - speed * 1.3 + Math.sin(world.uTime.value * 1.1) * .05) * h; swing += speed * h; }
      // The gas catches on the third try, then holds.
      const t = age - .9; u.uPower.value = still.matches ? 1 : t < 0 ? 0 : t < .07 || (t > .2 && t < .3) || t > .52 ? 1 : .12;
      u.uFlare.value = on ? u.uFlare.value * Math.exp(-dt * 3.2) : 1;
      const height = width / aspect; group.position.set(x, y, 0); group.rotation.z = swing;
      word.scale.set(width, height, 1); word.position.y = -drop;
      cords.forEach((c, i) => { const len = drop - height * .10, cx = (i ? .245 : -.13) * width; c.scale.set(.075, len, 1); c.position.set(cx, -len / 2, 0); });
    },
  };
}

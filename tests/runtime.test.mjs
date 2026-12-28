import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const audioSource = readFileSync(new URL('../audio.js', import.meta.url), 'utf8')
  .replace('import.meta.url', JSON.stringify(new URL('../audio.js', import.meta.url).href))
  .replace('export default audio;', 'globalThis.audio = audio;');

test('music preloads once, loops, pauses, resumes and respects mute', () => {
  const players = [];
  const context = { URL, Audio: class {
    constructor() { this.paused = true; this.plays = 0; players.push(this); }
    play() { this.paused = false; this.plays++; return Promise.resolve(); }
    pause() { this.paused = true; }
  } };
  vm.runInNewContext(audioSource, context);
  const { audio } = context;
  assert.equal(players.length, 1);
  assert.equal(players[0].preload, 'auto');
  assert.equal(players[0].loop, true);
  assert.equal(players[0].plays, 0);
  audio.playMusic();
  audio.playMusic();
  assert.equal(players[0].plays, 1);
  audio.pauseMusic();
  assert.equal(players[0].paused, true);
  audio.playMusic();
  assert.equal(players[0].plays, 2);
  assert.equal(players.length, 1);
  audio.setMuted(true);
  assert.equal(players[0].muted, true);
});

test('unavailable or blocked audio cannot throw into game controls', async () => {
  for (const mode of ['constructor', 'play', 'promise']) {
    const context = { URL, window: { AudioContext: class {
      constructor() { throw new Error('unavailable'); }
    } }, Audio: class {
      constructor() { if (mode === 'constructor') throw new Error('unavailable'); this.paused = true; }
      play() { if (mode === 'play') throw new Error('blocked'); return Promise.reject(new Error('blocked')); }
      pause() {}
    } };
    vm.runInNewContext(audioSource, context);
    assert.doesNotThrow(() => { context.audio.unlock(); context.audio.playMusic(); context.audio.pauseMusic(); });
    await new Promise(resolve => setImmediate(resolve));
  }
});

const game = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
function inputHarness() {
  const handlers = {};
  const canvasHandlers = {};
  const context = {
    window: { PointerEvent: true, addEventListener: (name, fn) => { handlers[name] = fn; } },
    canvas: { addEventListener: (name, fn) => { canvasHandlers[name] = fn; } },
    starts: 0,
  };
  vm.runInNewContext(`let gamePhase = 'IDLE', deathLockout = 0;
    function startGame() { starts++; gamePhase = 'PLAYING'; consumeInput(); }
    ${game.slice(game.indexOf('const input = {'), game.indexOf('function updatePhysics(delta)'))}
    globalThis.controls = { input, pressGameControl };
  `, context);
  return { context, handlers, canvasHandlers, ...context.controls };
}

test('Space starts synchronously and repeated keydown does not retrigger boost', () => {
  const { context, handlers, input } = inputHarness();
  handlers.keydown({ code: 'Space', repeat: false, preventDefault() {} });
  assert.equal(context.starts, 1);
  assert.equal(input.held, true);
  handlers.keydown({ code: 'Space', repeat: true, preventDefault() {} });
  assert.equal(input.justPressed, false);
  handlers.keyup({ code: 'Space' });
  assert.equal(input.held, false);
});

test('overlay press does not capture a pointer; outside release and blur clear held input', () => {
  const { context, handlers, input, pressGameControl, canvasHandlers } = inputHarness();
  pressGameControl({ pointerId: 1, currentTarget: { setPointerCapture() { assert.fail('hidden overlay captured pointer'); } }, preventDefault() {} });
  assert.equal(context.starts, 1);
  handlers.pointerup();
  assert.equal(input.held, false);
  input.held = true;
  canvasHandlers.lostpointercapture();
  assert.equal(input.held, false);
  input.held = true;
  input.justPressed = true;
  handlers.blur();
  assert.equal(input.held, false);
  assert.equal(input.justPressed, false);
});

test('every roof draws its neon edge exactly as wide as the surface you can land on', () => {
  const decks = readFileSync(new URL('../decks.js', import.meta.url), 'utf8');
  const context = {};
  const slice = decks.slice(decks.indexOf('  function resize(group'), decks.indexOf('  // Touchdown: the edge rings'));
  vm.runInNewContext(`const TOP = .2, BEAM_H = .27, PX = 1 / 96, W = 2172, H = 724;
    const houses = [[64, 98, 417, 240], [615, 98, 1497, 245], [1662, 98, 2117, 236]], beams = [[22, 84, 2150, 98]];
    const DROP = .8, NEON_PX = 1 / 185, NW = 2172, NH = 724, rails = [[36, 195, 42, 64], [248, 407, 256, 272]], signs = [[31, 449, 225, 701], [303, 450, 513, 700]], NEON = [[1, 2], [3, 4]];
    ${slice} globalThis.resize = resize;`, context);
  const value = () => ({ value: { set(...v) { this.v = v; } } });
  const part = () => ({ scale: { set(x, y) { this.x = x; this.y = y; } }, position: { set(x, y) { this.x = x; this.y = y; } }, material: { uniforms: { uRect: value(), uSize: value(), uWidth: {}, uHitT: {}, uSeed: {}, uFix: {}, uA: { value: { copy() {} } }, uB: { value: { copy() {} } } } } });
  const group = { userData: { home: part(), beam: part(), rail: part(), sign: part(), track: { scale: {} } } };
  for (const width of [12, 2.4, 8, 3.4, 5, 2.4]) for (let serial = 0; serial < 4; serial++) {
    context.resize(group, width, serial);
    const { home, beam, rail } = group.userData;
    assert.equal(rail.material.uniforms.uWidth.value, width);
    assert.ok(Math.abs(rail.position.y + .8 - .2) < 1e-9, 'the glass starts on the collision surface');
    const cut = rail.material.uniforms.uRect.value.v; assert.ok(cut[0] >= 0 && cut[2] <= 1, 'tubing is cut from inside the painting');
    assert.equal(beam.scale.x, width);
    assert.ok(Math.abs(beam.position.y + beam.scale.y / 2 - .2) < 1e-9);
    assert.ok(home.scale.x <= width, 'homes never stick out past the roof');
  }
});

test('moving decks carry grounded riders, leave airborne riders alone and keep hazards fixed', () => {
  const p = {x:-4,width:5,y:1,baseY:1,surfaceY:1.2,motion:{},hasObstacle:false,sink:0,group:{position:{x:0,y:1}}};
  const context = { drivePace:()=>8,director:{},owned:{},links:[],releasePlatform:()=>{},BIKE_SCREEN_X:-3,activeLanterns:[],badges:[],choice:null, activePlatforms:[p], activeObstacles:[], activeShards:[], standingPlatform:p,
    scrollSpeed:8,SCROLL_MAX:30,SCROLL_ACCEL:.05,totalDistance:0,spawnCursorX:100,
    PLATFORM_Y_MIN:-1,PLATFORM_Y_MAX:2.5,run:{seconds:14},
    physics:{y:1.5,prevY:1.5,isGrounded:true,forwardBonus:0},platformOffset:()=>.2 };
  vm.runInNewContext(game.slice(game.indexOf('function updateWorld(delta)'),game.indexOf('// Initial terrain fill')),context);
  context.updateWorld(1/60);
  assert.ok(Math.abs(context.physics.y-1.7)<1e-10);
  assert.ok(Math.abs(p.surfaceY-(p.group.position.y+.2))<1e-10);
  context.physics.isGrounded=false; context.platformOffset=()=>-.2;
  context.updateWorld(1/60);
  assert.ok(Math.abs(context.physics.y-1.7)<1e-10,'jumping rider must not be dragged by deck');
  p.hasObstacle=true; context.updateWorld(1/60);
  assert.equal(p.y,p.baseY);
  p.sinking=true; for (let i=0;i<120;i++) context.updateWorld(1/60);
  assert.ok(Math.abs(p.y-(p.baseY-.95))<1e-10,'a sinking roof settles at its floor and never drops away');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, tickRun, recordLanding } from '../progression.mjs';
test('inactive time earns nothing and long frame gaps cannot award milestones', () => {
  const run = createRun();
  tickRun(run, 120, false); assert.equal(run.seconds, 0);
  tickRun(run, 120, true); assert.equal(run.seconds, .1); assert.equal(run.next, 0);
});
test('milestones are awarded once in order and retries reset progress', () => {
  const run = createRun(), awards = [];
  for(let i=0;i<1210;i++) { const award = tickRun(run,.1,true); if(award) awards.push(award); }
  assert.deepEqual(awards,[30,60,120]); assert.equal(createRun().seconds,0);
});
test('landing challenge resets on non-flip landing without changing scores', () => {
  const run = createRun();
  for(let i=0;i<3;i++) recordLanding(run,1);
  assert.equal(run.streak,3); assert.match(run.message,/3 FLIP/);
  recordLanding(run,0); assert.equal(run.streak,0); assert.equal(run.bestStreak,3);
});

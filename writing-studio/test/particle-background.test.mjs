import test from 'node:test';
import assert from 'node:assert/strict';
import * as particles from '../public/particle-background.mjs';

test('particle density is bounded on mobile and large screens', () => {
  assert.ok(particles.particleCount(390) <= 900);
  assert.ok(particles.particleCount(4000) <= 2400);
});

test('reduced motion defaults to static, explicit activation works, and hidden pages stop the loop', () => {
  const handlers = {};
  let frames = 0;
  const motion = { matches: true, addEventListener: (name, cb) => { handlers.motion = cb; } };
  const context = new Proxy({}, { get: (target, key) => key in target ? target[key] : () => {} });
  const canvas = { getContext: () => context, style: {} };
  const button = { setAttribute() {}, addEventListener: (name, cb) => { handlers.click = cb; } };
  const doc = { hidden: false, getElementById: id => id === 'particleCanvas' ? canvas : button, addEventListener: (name, cb) => { handlers[name] = cb; } };
  const win = { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 3, matchMedia: () => motion, addEventListener: (name, cb) => { handlers[name] = cb; }, requestAnimationFrame: () => ++frames, cancelAnimationFrame() {} };
  particles.mountParticleBackground(win, doc);
  assert.equal(frames, 0);
  assert.equal(canvas.width, 2000);
  handlers.click();
  assert.equal(frames, 1);
  handlers.click();
  motion.matches = false; handlers.motion();
  assert.equal(frames, 2);
  doc.hidden = true; handlers.visibilitychange();
  handlers.resize();
  assert.equal(frames, 2);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../web/tracking/camera.js';
import { Motion } from '../web/tracking/motion.js';

// Build a pose in shoulder widths. Positive X is to the player's right,
// which maps to decreasing raw camera X. Depth is relative to the shoulder.
function setup({ width = 0.24, aspect = 4 / 3, step = 40 } = {}) {
  const punches = [], statuses = [];
  let pose, time = 0;
  const motion = new Motion({
    onPose: value => { pose = value; },
    onPunch: hand => punches.push(hand),
    onStatus: code => statuses.push(code)
  });
  motion.reset();
  function frame({ x = 0, y = 0, l = {}, r = {}, missing = [], world = true } = {}) {
    const p = [], w = [];
    function point(i, dx, dy, depth = 0) {
      p[i] = {
        x: 0.5 - (x + dx) * width, y: 0.22 + (y + dy) * width * aspect,
        z: -depth * width * 4, visibility: missing.includes(i) ? 0.1 : 0.99
      };
      w[i] = { x: -dx * 0.35, y: dy * 0.35, z: -depth * 0.35 };
    }
    point(0, 0, 0);
    point(7, -0.15, 0);
    point(8, 0.15, 0);
    for (const side of [0, 1]) {
      const sign = side ? 1 : -1;
      const { extension = 0, height = 0.18, depth = 0.62 + extension * 0.73,
        sweep = extension * 0.22, lift = extension * 0.62 } = side ? r : l;
      point(11 + side, sign * 0.5, 0.42);
      point(13 + side, sign * 0.55, 1.1 - lift);
      point(15 + side, sign * (0.4 - sweep), height + 0.1, depth);
      for (const i of [17, 19, 21]) point(i + side, sign * (0.4 - sweep), height - 0.1, depth);
    }
    motion.update(p, world ? w : [], aspect, time += step);
    return pose;
  }
  function hold(options, count = 30) {
    for (let i = 0; i < count; i++) frame(options);
    return pose;
  }
  return { frame, hold, punches, statuses, motion };
}

test('calibration needs a stable face and two shoulders, then can be re-centered', () => {
  const { hold, motion, statuses } = setup();
  hold({ missing: [0] });
  hold({ missing: [12] });
  assert.deepEqual(statuses, ['searching']);
  assert.equal(hold({}).x, 0);
  assert.deepEqual(statuses, ['searching', 'calibrating', 'ready']);
  assert.ok(hold({ x: 0.4 }).x >= 0.56);
  motion.reset();
  assert.equal(hold({ x: 0.4 }).x, 0);
  assert.equal(statuses.at(-1), 'ready');
});

test('movement is mirrored and scale independent, dodging and ducking never throw punches', () => {
  for (const { width, aspect, step } of [
    { width: 0.13, aspect: 16 / 9, step: 66 },
    { width: 0.37, aspect: 4 / 3, step: 33 }
  ]) {
    const { hold, punches } = setup({ width, aspect, step });
    hold({});
    assert.ok(hold({ x: 0.34 }, 2).x >= 0.56);
    assert.ok(hold({ x: -0.34 }, 2).x <= -0.56);
    assert.ok(hold({ y: 0.33 }, 2).y >= 0.52);
    assert.deepEqual(punches, []);
  }
});

test('guard needs both hands up and releases if one hand disappears', () => {
  const { hold, punches } = setup();
  const pose = hold({});
  assert.ok(pose.guard >= 0.62);
  assert.ok(pose.lx < 0.5 && pose.rx > 0.5);
  assert.ok(hold({ l: { height: 0.64 }, r: { height: 0.59 } }).guard >= 0.62);
  assert.ok(hold({ l: { height: 0.86 } }).guard < 0.62);
  assert.ok(hold({ l: { height: 1.1 } }).guard < 0.62);
  assert.ok(hold({}).guard >= 0.62);
  assert.ok(hold({ missing: [16] }).guard < 0.62);
  assert.deepEqual(punches, []);
});

test('an extension triggers once, holding cannot repeat, and retraction rearms each side', () => {
  for (const world of [true, false]) {
    const { hold, frame, punches } = setup();
    hold({ world });
    frame({ l: { extension: 0.3 }, world });
    hold({ l: { extension: 1 }, world });
    assert.deepEqual(punches, ['l']);
    hold({ world }, 5);
    hold({ l: { extension: 1 }, world });
    hold({ r: { extension: 1 }, world });
    assert.deepEqual(punches, ['l', 'l', 'r']);
  }
});

test('lateral hook, occluded elbow, slow reach, and stillness', () => {
  const { hold, frame, punches } = setup();
  hold({});
  for (let i = 0; i <= 50; i++) frame({ l: { extension: i / 50 } });
  assert.deepEqual(punches, []);
  hold({});
  frame({ l: { sweep: 0.58, lift: 0.4 } });
  assert.deepEqual(punches, ['l']);
  hold({});
  frame({ r: { extension: 1 }, missing: [14] });
  assert.deepEqual(punches, ['l', 'r']);
});

test('losing tracking clears dodge and block, reacquisition discards stale arm history', () => {
  const { hold, frame, statuses, punches } = setup();
  hold({});
  hold({ x: -0.4 });
  const lost = hold({ missing: [0] });
  assert.equal(statuses.at(-1), 'lost');
  assert.equal(lost.guard, 0);
  assert.equal(lost.x, 0);
  frame({ r: { extension: 1 } });
  assert.equal(statuses.at(-1), 'ready');
  assert.deepEqual(punches, []);
});

test('the stronger moving hand wins when the other shoulder also rotates', () => {
  const { hold, frame, punches } = setup();
  hold({});
  frame({ l: { extension: 0.54 }, r: { extension: 1 } });
  assert.deepEqual(punches, ['r']);
});

function mockDevices(t, getUserMedia) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices: { getUserMedia } }, configurable: true
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
}

test('denied permission reports a recoverable error and never requests a microphone', async t => {
  let constraints;
  mockDevices(t, async options => {
    constraints = options;
    throw new DOMException('Blocked', 'NotAllowedError');
  });
  const messages = [];
  const camera = new Camera({}, { onStatus: (...args) => messages.push(args) });
  await camera.start();
  assert.equal(constraints.audio, false);
  assert.equal(constraints.video.facingMode, 'user');
  assert.equal(messages.at(-1)[0], 'error');
  assert.match(messages.at(-1)[1], /allow camera/i);
});

test('a permission grant after switching to keyboard immediately releases the late stream', async t => {
  const { promise, resolve } = Promise.withResolvers();
  mockDevices(t, () => promise);
  const video = {}, codes = [];
  const camera = new Camera(video, { onStatus: code => codes.push(code) });
  const started = camera.start();
  camera.stop();
  let stopped = false;
  resolve({ getTracks: () => [{ stop() { stopped = true; } }] });
  await started;
  assert.equal(video.srcObject, null);
  assert.equal(stopped, true);
  assert.deepEqual(codes, ['loading']);
});

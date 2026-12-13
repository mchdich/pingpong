import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../web/tracking/camera.js';
import { Motion } from '../web/tracking/motion.js';

// Build a pose in shoulder widths. Positive X is to the player's right,
// which maps to decreasing raw camera X. Depth is relative to the shoulder.
function setup({ width = 0.24, aspect = 4 / 3, step = 40 } = {}) {
  const punches = [], powers = [], statuses = [];
  let pose, time = 0;
  const motion = new Motion({
    onPose: value => { pose = value; },
    onPunch: (hand, power) => {
      punches.push(hand);
      powers.push(power);
    },
    onStatus: code => statuses.push(code)
  });
  motion.reset();
  function frame({ x = 0, y = 0, l = {}, r = {}, missing = [], world = true,
    tilt = 0, shoulderTilt = 0, sx = 0, sy = 0 } = {}) {
    const p = [], w = [];
    function point(i, dx, dy, depth = 0) {
      p[i] = {
        x: 0.5 - (x + dx) * width, y: 0.22 + (y + dy) * width * aspect,
        z: -depth * width * 4, visibility: missing.includes(i) ? 0.1 : 0.99
      };
      w[i] = { x: -dx * 0.35, y: dy * 0.35, z: -depth * 0.35 };
    }
    point(0, 0, 0);
    point(7, -0.15 * Math.cos(tilt), -0.15 * Math.sin(tilt));
    point(8, 0.15 * Math.cos(tilt), 0.15 * Math.sin(tilt));
    for (const side of [0, 1]) {
      const sign = side ? 1 : -1;
      const { extension = 0, height = 0.18, depth = 0.62 + extension * 0.73,
        sweep = extension * 0.22, lift = extension * 0.62,
        elbowX = sign * 0.55, elbowDepth = 0 } = side ? r : l;
      point(11 + side, sx + sign * 0.5 * Math.cos(shoulderTilt),
        0.42 + sy + sign * 0.5 * Math.sin(shoulderTilt));
      point(13 + side, elbowX, 1.1 - lift, elbowDepth);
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
  return { frame, hold, punches, powers, statuses, motion };
}

test('rig directly mirrors calibrated nose, tilt, shoulders, crossed fists and independent elbows', () => {
  for (const options of [{ width: 0.13, aspect: 16 / 9 }, { width: 0.36, aspect: 4 / 3 }]) {
    const { motion, hold, frame } = setup(options);
    assert.equal(motion.pose.rig, null);
    hold({ x: 0.12, y: 0.04 });
    const { rig } = frame({
      x: 0.15, y: -0.1, tilt: -0.27, shoulderTilt: 0.21, sx: 0.1, sy: -0.06,
      l: { sweep: 0.85, height: -0.15, elbowX: -0.23, lift: 0.3 },
      r: { sweep: 0.7, height: 0.72, elbowX: 1.07, lift: 0.1 }
    });
    const expected = [0.03, -0.14, -0.27, 0.13, 0.22, 0.21,
      0.48, -0.29, 0, -0.2, 0.66, -0.27, 0.58, 0, 1.1, 0.86];
    assert.equal(rig.length, 16);
    expected.forEach((value, i) => assert.ok(Math.abs(value - rig[i]) < 1e-6, `rig[${i}] = ${rig[i]}`));
    const wide = frame({ l: { sweep: -1.4 }, r: { height: 1.6 } });
    assert.ok(Math.abs(wide.rig[6] + 1.92) < 1e-6);
    assert.ok(Math.abs(wide.rig[12] - 1.56) < 1e-6);
  }
});

test('rig reach follows a held extension, then retracts on the next sample, even during cooldown', () => {
  for (const world of [true, false]) {
    const { frame, hold, punches } = setup();
    assert.equal(hold({ world }).rig[8], 0);
    const partial = frame({ world, l: { extension: 0.5, elbowDepth: 0.3 } });
    assert.ok(partial.rig[8] > 0 && partial.rig[8] < 1);
    const extended = { world, l: { extension: 1, elbowDepth: 0.65 } };
    assert.ok(frame(extended).rig[8] > 0.99);
    assert.ok(hold(extended, 40).rig[8] > 0.99);
    assert.deepEqual(punches, ['l']);
    const back = frame({ world, r: { extension: 1, elbowDepth: 0.65 } });
    assert.equal(back.rig[8], 0);
    assert.ok(back.rig[13] > 0.99);
    assert.equal(frame({ world }).rig[13], 0);
  }
});

test('rig holds intermittent wrist and elbow loss, then lowers only the missing joints', () => {
  const { hold, frame } = setup();
  const before = hold({ l: { height: -0.1, lift: 0.3 } }).rig;
  const occluded = { missing: [13, 15], r: { height: 0.4 } };
  const during = hold(occluded, 3).rig;
  assert.deepEqual(during.slice(6, 11), before.slice(6, 11));
  assert.ok(Math.abs(during[12] - 0.4) < 1e-6);
  const after = frame(occluded).rig;
  assert.ok(after[7] > 1.5 && after[10] > 1);
  assert.ok(Math.abs(frame({ l: { height: 0.07 } }).rig[7] - 0.07) < 1e-6);
  assert.equal(hold({ missing: [0] }).rig, null);
});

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

test('high and wide cover tolerates a momentary occlusion, lowering a hand releases it', () => {
  for (const hz of [15, 20, 30]) {
    const { hold, frame, punches } = setup({ step: 1000 / hz });
    const raised = { height: -0.34, sweep: -0.32 };
    const cover = { l: raised, r: raised };
    hold({});
    assert.ok(hold(cover).guard >= 0.62);
    assert.ok(frame({ ...cover, missing: [15] }).guard >= 0.62);
    assert.ok(hold({ ...cover, missing: [15] }, 3).guard < 0.62);
    assert.ok(hold(cover).guard >= 0.62);
    assert.ok(frame({ l: { height: 1 }, r: raised }).guard < 0.62);
    assert.deepEqual(punches, []);
  }
});

test('raising both hands to the face blocks without firing, then permits a jab', () => {
  for (const hz of [15, 20, 30]) {
    const step = 1000 / hz;
    const { hold, frame, punches } = setup({ step });
    const arms = progress => {
      const hand = { height: 1.15 - 0.95 * progress, depth: 0.2 + 0.8 * progress,
        sweep: 0.17 * progress, lift: 0.26 * progress - 0.07 };
      return { l: hand, r: hand };
    };
    hold(arms(0));
    for (let t = step; t < 200; t += step) frame(arms(t / 200));
    assert.ok(frame(arms(1)).guard >= 0.62);
    assert.deepEqual(punches, []);
    frame({ ...arms(1), l: { extension: 1 } });
    assert.deepEqual(punches, ['l']);
  }
});

test('the same timed extension produces comparable power across camera rates, distances and hands', () => {
  for (const [duration, low, high] of [[440, 0.08, 0.3], [200, 0.38, 0.66], [110, 0.8, 1]]) {
    const measured = [];
    for (const hz of [15, 20, 30]) {
      for (const width of [0.13, 0.36]) {
        for (const hand of ['l', 'r']) {
          const step = 1000 / hz;
          const { frame, hold, powers, punches } = setup({ width, step });
          hold({});
          for (let t = step; t < duration + step; t += step) {
            frame({ [hand]: { extension: Math.min(1, t / duration) } });
          }
          assert.deepEqual(punches, [hand]);
          assert.ok(powers[0] >= low && powers[0] <= high, `${duration}ms at ${hz} Hz: ${powers[0]}`);
          measured.push(powers[0]);
        }
      }
    }
    assert.ok(Math.max(...measured) - Math.min(...measured) < 0.08);
  }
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
  const { hold, frame, punches, powers } = setup();
  hold({});
  for (let i = 0; i <= 50; i++) frame({ l: { extension: i / 50 } });
  assert.deepEqual(punches, []);
  hold({});
  frame({ l: { sweep: 0.58, lift: 0.4 } });
  assert.deepEqual(punches, ['l']);
  hold({});
  frame({ r: { extension: 1 }, missing: [14] });
  assert.deepEqual(punches, ['l', 'r']);
  assert.ok(powers.every(power => power >= 0.75 && power <= 1));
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

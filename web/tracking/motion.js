// Distances are in shoulder widths. Normalize before applying thresholds so
// the same motion works at different camera distances and aspect ratios.
const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const mix = (a, b, t) => a + (b - a) * t;
const gloveY = hand => clamp(0.3 + hand.y * 0.61);
const visible = p => p && (p.visibility ?? 1) > 0.35 && Number.isFinite(p.x + p.y + p.z);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const neutral = { x: 0, y: 0, guard: 0, lx: 0.25, ly: 0.45, rx: 0.75, ry: 0.45, rig: null };

function body(points, aspect, calibrating) {
  const nose = points[0], l = points[11], r = points[12];
  if (![nose, l, r].every(visible)) return;
  const width = Math.hypot(l.x - r.x, (l.y - r.y) / aspect);
  if (width < 0.08 || width > 0.92 || nose.y < 0 || nose.y > 1 ||
      nose.x < 0 || nose.x > 1) return;
  if (calibrating && [l, r].some(p => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 0.94)) return;
  // Ear midpoint damps the nose's small sideways jump during a head turn.
  const [a, b] = [points[7], points[8]];
  const x = visible(a) && visible(b) ? mix(nose.x, (a.x + b.x) / 2, 0.35) : nose.x;
  return { x, noseX: nose.x, y: nose.y / aspect, width };
}

function arm(points, world, side, head, aspect, scale, time) {
  const shoulder = points[11 + side], elbow = points[13 + side], wrist = points[15 + side];
  if (!visible(wrist)) return;
  // Blend the wrist with the thumb, pinky and index landmarks. An occluded
  // fingertip should not fling a glove or fire a strike.
  let x = wrist.x * 3, y = wrist.y * 3, count = 3;
  for (const i of [17, 19, 21]) {
    const p = points[i + side];
    if (visible(p) && Math.hypot(p.x - wrist.x, (p.y - wrist.y) / aspect) < scale * 0.6) {
      x += p.x;
      y += p.y;
      count++;
    }
  }
  const fistX = x / count, fistY = y / count / aspect;
  x = (head.x - fistX) / scale;
  y = (fistY - head.y) / scale;
  // Lite's image-space Z scales with the crop. Its world landmarks give
  // a more consistent measure of extension through torso rotation.
  let depth = (shoulder.z - wrist.z) / (scale * 4);
  if (world.length >= 17) {
    const span = distance(world[11], world[12]);
    const reach = (world[11 + side].z - world[15 + side].z) / span;
    if (span > 0.1 && Number.isFinite(reach)) depth = reach;
  }
  return {
    time, x, y, depth: clamp(depth, -1, 2.5),
    fistX, fistY,
    // Positive when the glove is above its own shoulder. Relative axes
    // separate an uppercut from a player simply standing up after a duck.
    high: (shoulder.y / aspect - fistY) / scale,
    inFrame: wrist.x >= 0 && wrist.x <= 1 && wrist.y >= 0 && wrist.y <= 1,
    lift: visible(elbow) ? (shoulder.y - elbow.y) / aspect / scale : null,
    inward: (shoulder.x - wrist.x) / scale * (side ? -1 : 1),
    // Accept a high cover or a chin guard. Two borderline measurements
    // shouldn't multiply into a false negative on an otherwise good guard.
    guard: clamp(Math.min((0.9 - Math.abs(x)) * 5, (0.8 - y) * 5,
      (y + 0.67) * 5, (1.43 - depth) * 4))
  };
}

// Infer depth even when the wrist overlaps the elbow in the camera image.
// An arm hanging down is straight too, so elbow angle alone is ambiguous.
function project(hand, world, side, lunge) {
  const forward = clamp((hand.depth - 0.65) / 0.67);
  const lifted = hand.lift === null ? 0 : clamp((hand.lift + 0.64) / 0.55);
  let open = 0, drive = 0;
  if (world.length >= 17 && hand.lift !== null) {
    const shoulder = world[11 + side], elbow = world[13 + side], wrist = world[15 + side];
    const upper = distance(shoulder, elbow), lower = distance(elbow, wrist);
    if (upper > 0.01 && lower > 0.01) {
      const span = distance(shoulder, wrist);
      const cosine = (span * span - upper * upper - lower * lower) / (2 * upper * lower);
      open = clamp((cosine + 0.25) / 1.05);
      // A hook can travel forward with a bent elbow. In that case the
      // upper arm points at the camera even as the wrist moves sideways.
      drive = clamp(((shoulder.z - elbow.z) / upper - 0.55) / 0.35) *
        clamp(((shoulder.y - elbow.y) / upper + 0.66) / 0.36);
    }
  }
  const aimed = clamp((hand.depth - 0.15) / 0.4);
  // Keep depth continuous as a tucked elbow begins to open. A downward
  // punch has less visible elbow lift, but still travels toward the lens.
  const straight = Math.max(mix(0.35, 1, lifted), clamp((hand.depth - 0.92) / 0.4)) *
    mix(forward, 1, lifted * open * aimed);
  hand.drive = drive * aimed;
  hand.reach = mix(Math.max(straight, hand.drive * mix(0.8, 1, open)), 1, lunge * aimed);
}

function roll(left, right, aspect) {
  if (!visible(left) || !visible(right)) return;
  // Project into the mirrored view before computing the clockwise angle.
  const dx = left.x - right.x, dy = (right.y - left.y) / aspect;
  return dx < 0 ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
}

// Project the observed movement onto the direction of the punch. All
// components are relative to the same shoulder and measured in shoulder
// widths. Decreasing depth or lowering an elbow cannot add forward speed.
function travel(reach, lift, sweep, rise, kind) {
  return Math.hypot(clamp(reach), 0.65 * clamp(lift),
    0.9 * clamp(sweep), kind === 'uppercut' ? 0.82 * clamp(rise) : 0);
}

function elbowRise(now, before) {
  return now.lift !== null && before.lift !== null ? now.lift - before.lift : 0;
}

class Strike {
  history = [];
  peak = null;
  last = -Infinity;
  reach = 0;

  candidate(now, time) {
    const history = this.history;
    if (time - this.last > 150) {
      this.peak = null;
      history.length = 0;
    }
    if (!now || now.y > 1.62 || now.y < -0.95) {
      history.length = 0;
      if (now) this.peak = null;
      return null;
    }
    if (this.peak) {
      const peak = this.peak;
      const released = elbowRise(now, peak) < -0.23 || now.depth < peak.depth - 0.22 ||
        now.inward < peak.inward - 0.38 || (peak.kind === 'uppercut' && now.high < peak.high - 0.32);
      const tucked = now.guard >= 0.62 && now.drive < 0.1 && now.lift < -0.47;
      if (released && (tucked || now.time - peak.time >= 120)) {
        this.peak = null;
      } else {
        peak.depth = Math.max(peak.depth, now.depth);
        if (now.lift !== null) peak.lift = Math.max(peak.lift ?? -Infinity, now.lift);
        peak.inward = Math.max(peak.inward, now.inward);
        peak.high = Math.max(peak.high, now.high);
        return null;
      }
    }
    while (history.length && now.time - history[0].time > 245) history.shift();
    let best = null, speed = 0;
    for (const prev of history) {
      const dt = now.time - prev.time;
      if (dt < 28) continue;
      const reach = now.depth - prev.depth;
      const lift = elbowRise(now, prev);
      const sweep = now.inward - prev.inward;
      const rise = now.high - prev.high;
      const drive = now.drive - prev.drive;
      // Bringing a single glove back to the chin can advance its wrist in
      // Z. An actual rising strike also brings the upper arm forward.
      if (now.lift !== null && now.lift < -0.47 && now.drive < 0.18 &&
          now.depth < 1.12 && rise > 0.2 && sweep < 0.25) continue;
      const straight = now.depth > 0.91 && reach > 0.19 &&
        (lift > 0.08 || sweep > 0.15 || reach > 0.36);
      const snap = now.depth > 0.6 && now.lift > -0.52 && lift > 0.32 && reach > 0.04;
      const turn = drive > 0.28 && now.drive > 0.35 && lift > 0.2 && reach > -0.12;
      const hook = now.depth > 0.35 && now.lift > -0.66 && ((sweep > 0.34 && lift > 0.12) ||
        (sweep > 0.15 && lift > 0.5));
      const uppercut = rise > 0.37 && prev.high < -0.08 && now.depth > 0.47 &&
        ((lift > 0.18 && (reach > 0.16 || now.lift > -0.48)) || drive > 0.22);
      if (!straight && !snap && !turn && !hook && !uppercut) continue;
      const kind = uppercut && rise > Math.max(reach, sweep, 1.24 * lift) ? 'uppercut'
        : hook && sweep > Math.max(0.85 * reach, 0.6 * lift) ? 'hook' : 'straight';
      const length = travel(reach, lift, sweep, rise, kind);
      // Weight the driving arm over the opposite shoulder's reaction.
      const score = length + 0.32 * clamp(drive) + 0.16 * now.reach;
      if (!best || score > best.score) best = { score, kind, origin: prev };
      speed = Math.max(speed, length * 1000 / Math.max(50, dt));
    }
    history.push(now);
    if (best) best.power = clamp((speed - 1) / 6.5, 0.05, 1);
    return best;
  }

  start(now, shot) {
    this.peak = { ...now, kind: shot.kind, origin: shot.origin };
    this.history.length = 0;
  }

  project(now) {
    let target = now.reach;
    const peak = this.peak;
    if (peak) {
      // The wrist can appear to stop moving in Z as the fist eclipses
      // the forearm. Recover that lost motion from its actual trajectory.
      // Holding or reversing a strike still follows the measured arm.
      const from = peak.origin;
      const lift = elbowRise(now, from);
      const length = travel(now.depth - from.depth, lift,
        now.inward - from.inward, now.high - from.high, peak.kind);
      const thrust = Math.max(length, 0.82 * lift + 0.25 * clamp(now.drive - from.drive));
      target = Math.max(target, clamp((thrust - 0.06) / 0.45));
    }
    // Let a fast jab resolve over a few samples when the next frame is
    // already on the way back. A held pose has no recovery delay.
    if (target < this.reach && target > 0.04) {
      target = mix(target, this.reach, Math.exp((this.last - now.time) / 34));
    }
    this.last = now.time;
    this.reach = target;
    return target;
  }
}

export class Motion {
  constructor({ onPose, onStatus, onPunch }) {
    this.onPose = onPose;
    this.onStatus = onStatus;
    this.onPunch = onPunch;
  }

  status(code, message) {
    if (code !== this.code) this.onStatus(code, message);
    this.code = code;
  }

  reset() {
    this.code = null;
    this.center = null;
    this.sample = null;
    this.last = -Infinity;
    this.clear();
    this.status('searching', 'Face the camera with both shoulders in view.');
  }

  clear() {
    this.lastStrike = [-Infinity, -Infinity];
    this.pose = { ...neutral };
    this.arms = [new Strike(), new Strike()];
    this.lastGuard = [-Infinity, -Infinity];
    this.previousHands = [];
    this.handsDownAt = -Infinity;
    this.seen = new Float64Array(16).fill(-Infinity);
    this.onPose(this.pose);
  }

  // All tracked joints share one calibrated frame of reference, including
  // the arms while crossing the body or recovering between strikes.
  rig(points, hands, aspect, time) {
    const { noseX, y, width } = this.center;
    const X = p => (noseX - p.x) / width;
    const Y = p => (p.y / aspect - y) / width;
    const left = points[11], right = points[12], previous = this.pose.rig;
    // The model occasionally swaps both sides during a fast head turn.
    // A reversed shoulder line (unlike crossed gloves) signals that glitch.
    if (left.x < right.x && time - this.seen[5] <= 150) return previous;
    if (left.x >= right.x) this.seen[5] = time;
    const tilt = roll(points[2], points[5], aspect) ?? roll(points[7], points[8], aspect);
    const rig = [X(points[0]), Y(points[0]), tilt ?? 0,
      (X(left) + X(right)) / 2, (Y(left) + Y(right)) / 2, roll(left, right, aspect)];
    if (tilt !== undefined) this.seen[2] = time;
    else if (time - this.seen[2] <= 150) rig[2] = previous[2];
    for (let side = 0; side < 2; side++) {
      const base = 6 + 5 * side;
      const hand = hands[side], elbow = points[13 + side], shoulder = points[11 + side];
      const sign = side ? 1 : -1;
      if (hand) {
        this.seen[base] = time;
        rig.push((noseX - hand.fistX) / width, (hand.fistY - y) / width, hand.reach);
      } else if (time - this.seen[base] <= 150) {
        rig.push(previous[base], previous[base + 1], previous[base + 2]);
      } else {
        rig.push(X(shoulder) + sign * 0.08, Y(shoulder) + 1.35, 0);
      }
      if (visible(elbow)) {
        this.seen[base + 3] = time;
        rig.push(X(elbow), Y(elbow));
      } else if (time - this.seen[base + 3] <= 150) {
        rig.push(previous[base + 3], previous[base + 4]);
      } else {
        rig.push(X(shoulder) + sign * 0.12, Y(shoulder) + 0.68);
      }
    }
    return rig;
  }

  loseTracking() {
    this.sample = null;
    if (this.center && this.code !== 'lost') {
      this.clear();
      this.status('lost', 'Step back into view to resume tracking.');
    } else if (!this.center) {
      this.status('searching', 'Face the camera with both shoulders in view.');
    }
  }

  update(points, world, aspect, time) {
    const head = body(points, aspect, !this.center);
    if (!head) {
      if (time - this.last > 320) this.loseTracking();
      return;
    }
    const elapsed = time - this.last;
    this.last = time;
    if (!this.center) {
      this.status('calibrating', 'Hold still for a moment.');
      const s = this.sample;
      if (!s || elapsed > 320 || Math.hypot(head.x - s.x, head.y - s.y) > 0.16 * s.width ||
          Math.abs(head.width - s.width) > 0.24 * s.width) {
        this.sample = { ...head, time, count: 1 };
        return;
      }
      s.count++;
      for (const k of ['x', 'noseX', 'y', 'width']) s[k] = mix(s[k], head[k], 1 / s.count);
      if (s.count < 5 || time - s.time < 600) return;
      this.center = s;
    }
    this.status('ready', 'Motion tracking active.');
    const center = this.center;
    const dx = (center.x - head.x) / center.width;
    const dy = (head.y - center.y) / center.width;
    const goal = {
      x: Math.sign(dx) * clamp((Math.abs(dx) - 0.055) / 0.38),
      y: clamp((dy - 0.055) / 0.36),
      guard: 1
    };
    const scale = mix(center.width, clamp(head.width, center.width * 0.7, center.width * 1.3), 0.35);
    const hands = [0, 1].map(side => arm(points, world, side, head, aspect, scale, time));
    // A change in apparent shoulder span contributes a modest common
    // forward displacement when a boxer steps toward the camera.
    const lunge = clamp((head.width / center.width - 1.05) * 0.8, 0, 0.24);
    for (let i = 0; i < 2; i++) {
      if (hands[i]) project(hands[i], world, i, lunge);
    }
    // Lifting both fists into cover can look like a depth change. Start a
    // fresh history at the guard so the player can immediately punch out.
    if (hands.every(a => a?.y > 0.82)) this.handsDownAt = time;
    const lifting = time - this.handsDownAt < 245 &&
      hands.every((a, i) => a?.inFrame && this.previousHands[i]?.inFrame &&
        a.y < this.previousHands[i].y - 0.035 && a.depth < 1.16);
    const crossed = hands.every((a, i) => a?.inFrame && a.inward > 0.54 && a.depth < 0.86 &&
      a.drive < 0.2 && a.inward - this.previousHands[i]?.inward > 0.1);
    this.previousHands = hands;
    if (lifting || crossed) {
      this.arms = [new Strike(), new Strike()];
    }
    let strike, shot;
    const candidates = hands.map((a, i) => this.arms[i].candidate(a?.inFrame ? a : null, time));
    if (candidates[0] || candidates[1]) {
      const side = (candidates[1]?.score ?? 0) > (candidates[0]?.score ?? 0) ? 1 : 0;
      this.arms[side].start(hands[side], candidates[side]);
      if (candidates[1 - side]) this.arms[1 - side].history.length = 0;
      // Match the referee's recovery times without delaying the visible
      // movement or queuing an early strike for a later frame.
      if (time - this.lastStrike[side] >= 380 && time - this.lastStrike[1 - side] >= 200) {
        shot = candidates[side];
        strike = side ? 'r' : 'l';
        this.lastStrike[side] = time;
      }
    }
    for (const side of [0, 1]) {
      const hand = side === 0 ? 'l' : 'r';
      const a = hands[side]?.inFrame ? hands[side] : null;
      if (a) {
        a.reach = this.arms[side].project(a);
        // A glove in front of the boxer is no longer shielding the face.
        a.guard = Math.min(a.guard, clamp((0.55 - a.reach) * 4));
      }
      // The detector can lose one wrist briefly where gloves overlap.
      // Keep an established cover for one or two frames only. A visible
      // hand dropping or extending must release guard immediately.
      if (a) this.lastGuard[side] = a.guard >= 0.62 ? time : -Infinity;
      if (!a && this.pose.guard >= 0.62 && time - this.lastGuard[side] <= 75) {
        goal[hand + 'x'] = this.pose[hand + 'x'];
        goal[hand + 'y'] = this.pose[hand + 'y'];
        goal.guard = Math.min(goal.guard, this.pose.guard);
      } else {
        goal[hand + 'x'] = a ? clamp(0.5 + a.x * 0.63) : neutral[hand + 'x'];
        goal[hand + 'y'] = a ? gloveY(a) : 0.87;
        goal.guard = Math.min(goal.guard, a?.guard ?? 0);
      }
    }
    // Use a time constant instead of a fixed frame count to keep lag low on
    // slow cameras. Fast movements use a shorter smoothing window.
    for (const key in goal) {
      const delta = Math.abs(this.pose[key] - goal[key]);
      const weight = 1 - Math.exp(-elapsed / (delta > 0.2 ? 19 : 45));
      goal[key] = mix(this.pose[key], goal[key], weight);
    }
    goal.rig = this.rig(points, hands, aspect, time);
    this.pose = goal;
    this.onPose(goal);
    if (shot) this.onPunch(strike, shot.power, shot.kind);
  }
}

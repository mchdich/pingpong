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
    inFrame: wrist.x >= 0 && wrist.x <= 1 && wrist.y >= 0 && wrist.y <= 1,
    lift: visible(elbow) ? (shoulder.y - elbow.y) / aspect / scale : null,
    inward: (shoulder.x - wrist.x) / scale * (side ? -1 : 1),
    // Accept a high cover or a chin guard. Two borderline measurements
    // shouldn't multiply into a false negative on an otherwise good guard.
    guard: clamp(Math.min((0.9 - Math.abs(x)) * 5, (0.8 - y) * 5,
      (y + 0.67) * 5, (1.43 - depth) * 4))
  };
}

// An arm straight down at rest has an open elbow too. Combine the angle
// between upper arm and forearm with lift and forward travel toward the lens.
function extension(hand, world, side) {
  const forward = clamp((hand.depth - 0.65) / 0.7);
  const lifted = hand.lift === null ? 0 : clamp((hand.lift + 0.6) / 0.55);
  let open = 0, drive = 0;
  if (world.length >= 17 && lifted > 0) {
    const shoulder = world[11 + side], elbow = world[13 + side], wrist = world[15 + side];
    const upper = distance(shoulder, elbow), lower = distance(elbow, wrist);
    if (upper > 0.01 && lower > 0.01) {
      const span = distance(shoulder, wrist);
      const cosine = (span * span - upper * upper - lower * lower) / (2 * upper * lower);
      open = clamp((cosine + 0.25) / 1.05);
      // A hook can travel forward with a bent elbow. In that case the
      // upper arm points at the camera even as the wrist moves sideways.
      drive = clamp(((shoulder.z - elbow.z) / upper - 0.64) / 0.26) *
        clamp(((shoulder.y - elbow.y) / upper + 0.6) / 0.3);
    }
  }
  const aimed = clamp((hand.depth - 0.15) / 0.4);
  const straight = Math.max(lifted, clamp((hand.depth - 1) / 0.35)) *
    mix(forward, 1, lifted * open * aimed);
  return Math.max(straight, drive * aimed * mix(0.55, 1, open));
}

function roll(left, right, aspect) {
  if (!visible(left) || !visible(right)) return;
  // Project into the mirrored view before computing the clockwise angle.
  const dx = left.x - right.x, dy = (right.y - left.y) / aspect;
  return dx < 0 ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
}

// Each arm has a short, time-based history and a release latch. Compare the
// wrist to its own shoulder rather than screen space so a dodge is not a jab.
class Strike {
  history = [];
  peak = null;

  update(now) {
    const history = this.history;
    if (!now || now.y > 0.86 || now.y < -0.52) {
      history.length = 0;
      if (now?.y > 0.86) this.peak = null;
      return 0;
    }
    if (this.peak) {
      const peak = this.peak;
      const lowered = now.lift !== null && peak.lift !== null && now.lift < peak.lift - 0.23;
      const released = lowered || now.depth < peak.depth - 0.22 ||
        now.inward < peak.inward - 0.38 || (now.depth < 0.78 && now.lift < -0.42);
      if (now.time - peak.time >= 120 && released) {
        this.peak = null;
      } else {
        peak.depth = Math.max(peak.depth, now.depth);
        if (now.lift !== null) peak.lift = Math.max(peak.lift ?? -Infinity, now.lift);
        peak.inward = Math.max(peak.inward, now.inward);
        return 0;
      }
    }
    while (history.length && now.time - history[0].time > 245) history.shift();
    let strength = 0, speed = 0;
    for (const prev of history) {
      const dt = now.time - prev.time;
      if (dt < 28 || now.lift < -0.58 || now.y > 0.78) continue;
      const reach = now.depth - prev.depth;
      const raise = now.lift !== null && prev.lift !== null ? now.lift - prev.lift : 0;
      const sweep = now.inward - prev.inward;
      const straight = now.depth > 0.91 && reach > 0.19 &&
        (raise > 0.08 || sweep > 0.15 || reach > 0.36);
      const snap = now.depth > 0.68 && raise > 0.3 && reach > 0.04;
      // A fist directly in front of the forearm can be foreshortened.
      // Count a decisive elbow lift with a sweep even when Z is uncertain.
      const hook = now.depth > 0.35 && ((sweep > 0.42 && raise > 0.15) ||
        (sweep > 0.15 && raise > 0.5));
      if (straight || snap || hook) {
        strength = Math.max(strength, clamp(reach) + clamp(raise) + clamp(sweep));
        // Peak outward motion in shoulder widths per second. Depth captures
        // a straight, sweep captures a hook, and the elbow helps when the
        // wrist obscures the forearm. Bound very short samples to limit jitter.
        const travel = Math.hypot(clamp(reach), 0.65 * clamp(raise), 0.9 * clamp(sweep));
        speed = Math.max(speed, travel * 1000 / Math.max(50, dt));
      }
    }
    if (strength) {
      // A deliberate extension around 2 widths/s is gentle. A quick
      // extension around 7.5 widths/s reaches full game power.
      this.peak = { ...now, power: clamp((speed - 1) / 6.5, 0.05, 1) };
      history.length = 0;
    } else {
      history.push(now);
    }
    return strength;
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
    this.lastStrike = -Infinity;
    this.pose = { ...neutral };
    this.arms = [new Strike(), new Strike()];
    this.lastGuard = [-Infinity, -Infinity];
    this.handsDownAt = -Infinity;
    this.seen = new Float64Array(16).fill(-Infinity);
    this.onPose(this.pose);
  }

  // The renderer receives continuous measurements in one fixed coordinate
  // system, independent of the gesture thresholds, punch latch and cooldown.
  rig(points, world, hands, aspect, time) {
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
        rig.push((noseX - hand.fistX) / width, (hand.fistY - y) / width, extension(hand, world, side));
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
    // Lifting both fists into cover can look like a depth change. Start a
    // fresh history at the guard so the player can immediately punch out.
    if (this.pose.ly > 0.73 && this.pose.ry > 0.73) this.handsDownAt = time;
    if (time - this.handsDownAt < 245 && hands.every(a => a?.inFrame && a.guard >= 0.62) &&
        this.pose.ly - gloveY(hands[0]) > 0.05 && this.pose.ry - gloveY(hands[1]) > 0.05) {
      this.arms = [new Strike(), new Strike()];
    }
    let strike, power, strongest = 0;
    for (const side of [0, 1]) {
      const hand = side === 0 ? 'l' : 'r';
      const a = hands[side]?.inFrame ? hands[side] : null;
      // The opposite arm can move too. Avoid biasing simultaneous
      // candidates toward the arm we happened to evaluate first.
      const strength = this.arms[side].update(a);
      if (strength > strongest) {
        strike = hand;
        strongest = strength;
        power = this.arms[side].peak.power;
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
    goal.rig = this.rig(points, world, hands, aspect, time);
    this.pose = goal;
    this.onPose(goal);
    if (strike && time - this.lastStrike > 250) {
      this.lastStrike = time;
      this.onPunch(strike, power);
    }
  }
}

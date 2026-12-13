// Distances are in shoulder widths. Normalize before applying thresholds so
// the same motion works at different camera distances and aspect ratios.
const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const mix = (a, b, t) => a + (b - a) * t;
const visible = p => p && (p.visibility ?? 1) > 0.35 && Number.isFinite(p.x + p.y + p.z);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const neutral = { x: 0, y: 0, guard: 0, lx: 0.25, ly: 0.45, rx: 0.75, ry: 0.45 };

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
  return { x, y: nose.y / aspect, width };
}

function arm(points, world, side, head, aspect, scale, time) {
  const shoulder = points[11 + side], elbow = points[13 + side], wrist = points[15 + side];
  if (!visible(wrist) || wrist.x < 0 || wrist.x > 1 || wrist.y < 0 || wrist.y > 1) return;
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
  x = (head.x - x / count) / scale;
  y = (y / count / aspect - head.y) / scale;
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
    lift: visible(elbow) ? (shoulder.y - elbow.y) / aspect / scale : null,
    inward: (shoulder.x - wrist.x) / scale * (side ? -1 : 1),
    // The wrist sits below the knuckles. Allow a tucked guard at chin
    // height even when the camera foreshortens the shoulder span.
    guard: clamp((0.78 - Math.abs(x)) * 5) *
      clamp((0.62 - Math.abs(y - 0.18)) * 5) * clamp((1.38 - depth) * 4)
  };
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
    let strength = 0;
    for (const prev of history) {
      if (now.time - prev.time < 28 || now.lift < -0.58 || now.y > 0.78) continue;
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
      }
    }
    if (strength) {
      this.peak = { ...now };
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
    this.onPose(this.pose);
  }

  update(points, world, aspect, time) {
    const head = body(points, aspect, !this.center);
    if (!head) {
      if (time - this.last > 320) {
        this.sample = null;
        if (this.center && this.code !== 'lost') {
          this.clear();
          this.status('lost', 'Step back into view to resume tracking.');
        } else if (!this.center) {
          this.status('searching', 'Face the camera with both shoulders in view.');
        }
      }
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
      for (const k of ['x', 'y', 'width']) s[k] = mix(s[k], head[k], 1 / s.count);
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
    let strike, strongest = 0;
    for (const side of [0, 1]) {
      const hand = side === 0 ? 'l' : 'r';
      const a = arm(points, world, side, head, aspect, scale, time);
      // The opposite arm can move too. Avoid biasing simultaneous
      // candidates toward the arm we happened to evaluate first.
      const strength = this.arms[side].update(a);
      if (strength > strongest) {
        strike = hand;
        strongest = strength;
      }
      goal[hand + 'x'] = a ? clamp(0.5 + a.x * 0.63) : neutral[hand + 'x'];
      goal[hand + 'y'] = a ? clamp(0.3 + a.y * 0.61) : 0.87;
      goal.guard = Math.min(goal.guard, a?.guard ?? 0);
    }
    // Use a time constant instead of a fixed frame count to keep lag low on
    // slow cameras. Fast movements use a shorter smoothing window.
    for (const key in goal) {
      const delta = Math.abs(this.pose[key] - goal[key]);
      const weight = 1 - Math.exp(-elapsed / (delta > 0.2 ? 19 : 45));
      goal[key] = mix(this.pose[key], goal[key], weight);
    }
    this.pose = goal;
    this.onPose(goal);
    if (strike && time - this.lastStrike > 250) {
      this.lastStrike = time;
      this.onPunch(strike);
    }
  }
}

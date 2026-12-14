// The stickman as a line drawing: a solid round head and round-ended lines
// for his body, arms and legs, all in one light blue, with long legs.
//
// (He was text at first. On 13 Dec 2026 the user asked for a drawn blue
// stick figure, in the style of the ones in stick-figure animations, and
// then sent a picture to match: light blue, a filled head, long legs.)
//
// A pose says where his hips, neck, hands and feet are. His elbows and
// knees are worked out from those, so his arms and legs always stay the
// same length. Everything is measured from the spot between his feet, with
// up as minus, and drawn facing right; facing left is the mirror image.
export const COLOR = "#62cbfb";
const THIGH = 11, SHIN = 11, UPPER = 8, FORE = 8, HEAD_UP = 5, HEAD_R = 5.6;
const LINE = 3.2;                    // how thick his lines are
// The poses below were worked out for legs 18 long. His legs are 22 long
// now, so everything about his legs is stretched by this much, and the rest
// of him is lifted to sit on top of them.
const LEG_K = (THIGH + SHIN) / 18;
const n = (v) => Math.round(v * 10) / 10;

// A two-part limb from a to b. Gives where the joint goes, and where the
// end really is (b may be further away than the limb can reach).
function bend(a, b, l1, l2, side) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 0.001;
  const use = Math.max(Math.abs(l1 - l2) + 0.05, Math.min(l1 + l2 - 0.05, d));
  const ux = dx / d, uy = dy / d;
  const along = (l1 * l1 + use * use - l2 * l2) / (2 * use), off = Math.sqrt(Math.max(0, l1 * l1 - along * along)) * side;
  return { joint: [a[0] + ux * along - uy * off, a[1] + uy * along + ux * off], end: [a[0] + ux * use, a[1] + uy * use] };
}

// Where things are in each pose. t: seconds (or, for walking, running and
// climbing, how far through the stride he is). o.p: how far through a
// one-off move he is, 0 to 1. o.aim: the angle he is aiming at.
// p.elbow = -1 bends his elbows the other way (for lying down, so they do
// not go through the floor).
const POSES = {
  stand: (p, t) => { p.hands = [[7, -17.5], [-7, -17.5]]; p.drop(0.4 + Math.sin(t * 2) * 0.4); },
  walk: (p, t) => {
    const c = Math.cos(t), s = Math.sin(t);
    // The foot in the air swings forward; the one on the ground goes back.
    p.feet = [[6.5 * c, -Math.max(0, -s) * 3.5], [-6.5 * c, -Math.max(0, s) * 3.5]];
    p.hands = [[-5 * c, -18], [5 * c, -18]];
    p.neck[0] = 1;
    p.drop(0.7);                     // hips low enough for both feet to reach the ground
  },
  run: (p, t) => {
    const c = Math.cos(t), s = Math.sin(t);
    p.feet = [[11 * c, -Math.max(0, -s) * 7], [-11 * c, -Math.max(0, s) * 7]];
    p.hands = [[-7 * c + 4, -23 + 2 * s], [7 * c + 4, -23 - 2 * s]];
    p.hip = [0, -14]; p.neck = [6, -28]; p.weapon = -0.6;   // a low, leaning run, so his long stride reaches the ground
  },
  climb: (p, t) => {
    const s = Math.sin(t);
    p.hip = [-3, -19]; p.neck = [-1, -34];
    p.hands = [[7, -42 + 5 * s], [7, -42 - 5 * s]];
    p.feet = [[6, -6 + 4 * s], [6, -6 - 4 * s]];
  },
  held: (p, t) => {
    p.hands = [[9 + Math.sin(8 * t), -40 + 3 * Math.sin(9 * t)], [-9 - Math.sin(8 * t), -40 - 3 * Math.sin(9 * t)]];
    p.feet = [[3 + 4 * Math.sin(7 * t), -1], [-3 + 4 * Math.sin(7 * t + 2), -1]];
  },
  fall: (p, t) => {
    p.hands = [[10, -45 + 2 * Math.sin(14 * t)], [-10, -45 - 2 * Math.sin(14 * t)]];
    p.feet = [[7 + Math.sin(12 * t), -1], [-7 - Math.sin(12 * t), -2]];
  },
  leap: (p) => { p.neck = [7, -30]; p.hands = [[13, -42], [-7, -22]]; p.feet = [[-9, -6], [-3, -1]]; p.weapon = -1.6; },
  swing: (p, t, o) => {
    const a = -2.3 + 2.9 * (o.p || 0);
    p.neck = [4 * (o.p || 0), -32];
    p.hands = [[p.neck[0] + 15 * Math.cos(a), p.neck[1] + 15 * Math.sin(a)], [-6, -20]];
    p.feet = [[7, 0], [-6, 0]]; p.weapon = a;
  },
  aim: (p, t, o) => {
    const a = o.aim || 0, c = Math.cos(a), s = Math.sin(a);
    p.hands = [[15 * c, -32 + 15 * s], [6 * c, -31 + 6 * s]];
    p.feet = [[6, 0], [-6, 0]]; p.weapon = a;
  },
  throw: (p, t, o) => {
    const a = -2.6 + 2.6 * (o.p || 0);
    p.neck = [-2 + 5 * (o.p || 0), -32];
    p.hands = [[p.neck[0] + 15 * Math.cos(a), -32 + 15 * Math.sin(a)], [-6, -20]];
    p.feet = [[7, 0], [-6, 0]]; p.weapon = a;
  },
  draw: (p, t, o) => { const q = o.p || 0; p.hands = [[-4 + 14 * q, -20 - 22 * q], [-5, -17]]; p.weapon = -2.4 + 1.3 * q; },
  flat: (p) => { p.elbow = -1; p.hip = [2, -3]; p.neck = [-13, -5]; p.hands = [[-3, -1.5], [-10, -1]]; p.feet = [[19, -1.5], [18, -3]]; },
  sleep: (p, t) => { p.elbow = -1; p.hip = [2, -3]; p.neck = [-13, -5 - Math.sin(t * 1.5) * 0.5]; p.hands = [[-3, -1.5], [-10, -1]]; p.feet = [[19, -1.5], [18, -3]]; },
  getup: (p) => { p.hip = [0, -9]; p.neck = [-7, -21]; p.hands = [[-10, -2], [1, -9]]; p.feet = [[9, 0], [-1, 0]]; },
  crouch: (p) => { p.hip = [0, -9]; p.neck = [3, -22]; p.hands = [[9, -9], [-5, -9]]; p.feet = [[5, 0], [-5, 0]]; },
  sit: (p) => { p.hip = [-2, -3]; p.neck = [-3, -18]; p.hands = [[6, -7], [-8, -2]]; p.feet = [[13, 0], [11, -0.5]]; },
  wave: (p, t) => { p.hands[0] = [10 + 2 * Math.sin(9 * t), -45]; },
  cheer: (p, t) => {
    const hop = Math.abs(Math.sin(6 * t)) * 3, w = Math.sin(10 * t);
    p.hands = [[9 + w, -46], [-9 - w, -46]];
    p.drop(-hop); p.feet = [[4, -hop], [-4, -hop]];
  },
  reach: (p) => { p.hands = [[4, -50], [-3, -50]]; p.drop(-1); },
  think: (p) => { p.neck = [1, -32]; p.hands = [[3, -35], [-5, -17]]; },
  shake: (p, t) => {
    const j = Math.sin(30 * t) * 1.5;
    p.hip = [j, -17]; p.neck = [3 + j, -32];
    p.hands = [[13, -31], [13, -24]]; p.feet = [[6, 0], [-5, 0]];
  },
  kick: (p) => { p.neck = [-4, -31]; p.hands = [[-9, -24], [6, -26]]; p.feet = [[15, -9], [-3, 0]]; },
  hop: (p, t) => {
    const b = Math.abs(Math.sin(9 * t)) * 4;
    p.drop(-b); p.hands = [[8, -26 - b], [-8, -26 - b]]; p.feet = [[5, -9 - b], [-1, -b]];
  },
  pick: (p, t) => { const s = Math.sin(13 * t); p.hip = [0, -15]; p.neck = [3, -29]; p.hands = [[12.5, -21 + s], [11, -17 - s]]; },
  file: (p, t) => { p.neck = [2, -32]; p.hands = [[11 + 3 * Math.sin(15 * t), -24], [9, -20]]; },
  dig: (p, t) => { const s = 3 * Math.sin(10 * t); p.hip = [-3, -12]; p.neck = [7, -23]; p.hands = [[13, -5 + s], [10, -8 + s]]; p.feet = [[4, 0], [-8, 0]]; },
  tumble: (p) => { p.hip = [0, -12]; p.neck = [3, -25]; p.hands = [[9, -15], [-5, -12]]; p.feet = [[7, -3], [-4, -5]]; },
  // Push-ups: flat out on hands and toes, going up and down.
  pushup: (p, t) => { const d = (Math.sin(t * 3) + 1) * 2; p.elbow = -1; p.hip = [4, -5 - d]; p.neck = [-10, -7 - d]; p.hands = [[-10, 0], [-8, 0]]; p.feet = [[18, 0], [17, 0]]; },
  // Sitting with something held up in front to read.
  read: (p) => { p.hip = [-2, -3]; p.neck = [-3, -18]; p.hands = [[6, -14], [5, -12]]; p.feet = [[13, 0], [11, -0.5]]; },
  dizzy: (p, t) => { p.neck = [Math.sin(5 * t) * 3, -32]; p.hands = [[7, -20], [-7, -20]]; p.feet = [[5, 0], [-5, 0]]; },
};

function pose(name, t, o) {
  const p = { hip: [0, -17], neck: [0, -32], hands: [[5, -17], [-5, -17]], feet: [[4, 0], [-4, 0]], weapon: -1.1 };
  p.drop = (dy) => { p.hip[1] += dy; p.neck[1] += dy; p.hands[0][1] += dy; p.hands[1][1] += dy; };
  const opts = o || {};
  (POSES[name] || POSES.stand)(p, t || 0, opts);
  delete p.drop;
  // opts.legs: how many times longer than usual this one's legs are.
  const legs = opts.legs || 1, k = LEG_K * legs;
  const lift = p.hip[1] * (k - 1);
  p.hip[1] += lift; p.neck[1] += lift; p.hands[0][1] += lift; p.hands[1][1] += lift;
  p.feet = p.feet.map((f) => [f[0] * k, f[1] * k]);
  // opts.lean: how far forward this one leans when it is on its feet.
  if (opts.lean && p.neck[1] - p.hip[1] < -10) { p.neck[0] += opts.lean; p.hands[0][0] += opts.lean; p.hands[1][0] += opts.lean; }
  const dx = p.neck[0] - p.hip[0], dy = p.neck[1] - p.hip[1], len = Math.hypot(dx, dy) || 1;
  p.head = [p.neck[0] + (dx / len) * HEAD_UP, p.neck[1] + (dy / len) * HEAD_UP];
  p.elbows = []; p.knees = [];
  p.hands = p.hands.map((h, i) => { const b = bend(p.neck, h, UPPER, FORE, p.elbow || 1); p.elbows[i] = b.joint; return b.end; });
  p.feet = p.feet.map((f, i) => { const b = bend(p.hip, f, THIGH * legs, SHIN * legs, -1); p.knees[i] = b.joint; return b.end; });
  return p;
}

// The same, for a figure with features of its own (see featureSvg): its leg
// length and its lean are part of how it stands, so they go into the pose.
const poseFor = (features, name, t, o) => pose(name, t, { ...(o || {}), legs: (features && features.legs) || 1, lean: (features && features.lean) || 0 });

// His weapons are drawn the way he is: bold lines with round ends, in flat
// colours, with no fine detail. (The user asked on 13 Dec 2026 for them to
// "look drawn"; before that they were thin outlines.)
const INK = { steel: "#e8eef5", gold: "#f2c94c", wood: "#b07a3c", iron: "#aeb8c2", dark: "#2a2f36", shine: "#6b7480", rope: "#d8e0e8", bars: "#c9d3dd", arrow: "#e8d5a8", flame: "#ff9d2e", water: "#4fb6ff", hemp: "#d9b77a", bolt: "#7dffb0" };
const ink = (d, colour, width) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

// A bomb: a round black ball with a bent fuse and a flame on the end.
function bombSvg(x, y) {
  return `<circle cx="${n(x)}" cy="${n(y)}" r="6.5" fill="${INK.dark}" stroke="${INK.shine}" stroke-width="1.3"/>` + ink(`M${n(x - 3.5)} ${n(y - 1.5)}q0.5 -2.5 3 -3.5`, INK.shine, 1.4)
    + ink(`M${n(x + 3)} ${n(y - 6)}q2 -5 6 -4`, INK.arrow, 1.8)
    + `<circle cx="${n(x + 9.5)}" cy="${n(y - 10.5)}" r="2.6" fill="${INK.flame}"/><circle cx="${n(x + 9.5)}" cy="${n(y - 10.5)}" r="1.1" fill="${INK.gold}"/>`;
}

// A round net, r across its middle: a hoop with the mesh drawn in.
function netSvg(x, y, r) {
  let mesh = "";
  [-0.5, 0, 0.5].forEach((k) => {
    const half = Math.sqrt(1 - k * k) * r;
    mesh += `M${n(x + k * r)} ${n(y - half)}v${n(2 * half)}M${n(x - half)} ${n(y + k * r)}h${n(2 * half)}`;
  });
  return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="rgba(216,224,232,.1)" stroke="${INK.rope}" stroke-width="2.2"/>` + ink(mesh, INK.rope, 1.1);
}

// A little cage, w wide and h tall, with three bars and a ring on top.
function cageSvg(x, y, w, h) {
  const l = x - w / 2, t = y - h / 2;
  let bars = "";
  [0.25, 0.5, 0.75].forEach((k) => { bars += `M${n(l + w * k)} ${n(t)}v${n(h)}`; });
  return `<rect x="${n(l)}" y="${n(t)}" width="${n(w)}" height="${n(h)}" rx="2.5" fill="rgba(0,0,0,.18)" stroke="${INK.bars}" stroke-width="2.4"/>` + ink(bars, INK.bars, 1.8)
    + `<circle cx="${n(x)}" cy="${n(t - 3.2)}" r="2.4" fill="none" stroke="${INK.bars}" stroke-width="1.6"/>`;
}

// An arrow with its point at (x, y), flying along (ux, uy).
function arrowSvg(x, y, ux, uy, length) {
  const tx = x - ux * length, ty = y - uy * length, vx = -uy, vy = ux;
  return ink(`M${n(tx)} ${n(ty)}L${n(x - ux * 3)} ${n(y - uy * 3)}`, INK.arrow, 2.2)
    + ink(`M${n(tx)} ${n(ty)}l${n(-ux * 4 + vx * 3)} ${n(-uy * 4 + vy * 3)}M${n(tx)} ${n(ty)}l${n(-ux * 4 - vx * 3)} ${n(-uy * 4 - vy * 3)}`, INK.steel, 1.6)
    + `<path d="M${n(x + ux * 2)} ${n(y + uy * 2)}L${n(x - ux * 4 + vx * 3.2)} ${n(y - uy * 4 + vy * 3.2)}L${n(x - ux * 4 - vx * 3.2)} ${n(y - uy * 4 - vy * 3.2)}Z" fill="${INK.steel}" stroke="${INK.steel}" stroke-width="1" stroke-linejoin="round"/>`;
}

// The four the crew added: a boomerang (a bent stick, turned by "spin"), a
// slingshot's stone, a water balloon and its splash, and a lasso's loop.
function boomerangSvg(x, y, spin) {
  const c = Math.cos(spin), s = Math.sin(spin), p = (k, j) => n(x + k * c - j * s) + " " + n(y + k * s + j * c);
  return ink(`M${p(-4, -7)}L${p(4, 0)}L${p(-4, 7)}`, INK.wood, 3.2);
}
const pelletSvg = (x, y) => `<circle cx="${n(x)}" cy="${n(y)}" r="2.6" fill="${INK.iron}"/>`;
function balloonSvg(x, y) {
  return `<circle cx="${n(x)}" cy="${n(y)}" r="6" fill="${INK.water}"/>` + ink(`M${n(x - 3)} ${n(y - 1.5)}q0.5 -2.5 3 -3`, "#d6f0ff", 1.4) + ink(`M${n(x)} ${n(y + 6)}l-1.5 3h3z`, INK.water, 1.2);
}
function splashSvg(x, y, grown) {
  let drops = "";
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, r = 8 + 26 * grown; drops += `<circle cx="${n(x + Math.cos(a) * r)}" cy="${n(y + Math.sin(a) * r * 0.7)}" r="${n(3.2 * (1 - grown) + 0.6)}" fill="${INK.water}"/>`; }
  return drops;
}
// A blaster's bolt of light, and a bazooka's rocket, each flying along (ux, uy).
const boltSvg = (x, y, ux, uy) => ink(`M${n(x - ux * 10)} ${n(y - uy * 10)}L${n(x)} ${n(y)}`, INK.bolt, 2.6);
function rocketSvg(x, y, ux, uy) {
  return ink(`M${n(x - ux * 10)} ${n(y - uy * 10)}L${n(x + ux * 2)} ${n(y + uy * 2)}`, INK.iron, 5) + `<circle cx="${n(x + ux * 4)}" cy="${n(y + uy * 4)}" r="2.6" fill="#ff5a52"/><circle cx="${n(x - ux * 13)}" cy="${n(y - uy * 13)}" r="2.4" fill="${INK.flame}"/>`;
}
const lassoSvg = (x, y, r) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(r)}" ry="${n(r * 0.8)}" fill="none" stroke="${INK.hemp}" stroke-width="2.4"/>` + ink(`M${n(x - r)} ${n(y)}q-4 5 -2 9`, INK.hemp, 2);

// What he is holding, drawn at his hand h and pointing along angle a.
function weaponSvg(kind, h, a) {
  const u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]];
  const xy = (k, j) => [h[0] + u[0] * k + v[0] * j, h[1] + u[1] * k + v[1] * j];
  const at = (k, j) => { const q = xy(k, j); return n(q[0]) + " " + n(q[1]); };
  const line = (k1, j1, k2, j2, colour, width) => ink(`M${at(k1, j1)}L${at(k2, j2)}`, colour, width);
  if (kind === "sword") {
    const blade = `<path d="M${at(6, -1.7)}L${at(22, -1.7)}L${at(27, 0)}L${at(22, 1.7)}L${at(6, 1.7)}Z" fill="${INK.steel}" stroke="${INK.steel}" stroke-width="1.2" stroke-linejoin="round"/>`;
    const pommel = xy(-4.5, 0);
    return blade + line(-3, 0, 4, 0, INK.wood, 3.2) + line(5, -5, 5, 5, INK.gold, 3) + `<circle cx="${n(pommel[0])}" cy="${n(pommel[1])}" r="1.9" fill="${INK.gold}"/>`;
  }
  if (kind === "hammer") return line(-4, 0, 17, 0, INK.wood, 3.2) + line(18, -6.5, 18, 6.5, INK.iron, 8.5);
  if (kind === "bow") {
    const tip = xy(15, 0);
    return ink(`M${at(0, 13)}Q${at(14, 0)} ${at(0, -13)}`, INK.wood, 3) + line(0, 13, 0, -13, INK.steel, 1.2) + arrowSvg(tip[0], tip[1], u[0], u[1], 14);
  }
  if (kind === "bomb") { const c = xy(7, 0); return bombSvg(c[0], c[1]); }
  if (kind === "net") { const c = xy(21, 0); return line(-3, 0, 13, 0, INK.wood, 2.8) + netSvg(c[0], c[1], 8); }
  if (kind === "trap") { const c = xy(11, 0); return cageSvg(c[0], c[1], 15, 15); }
  if (kind === "boomerang") return ink(`M${at(3, -7)}L${at(11, 0)}L${at(3, 7)}`, INK.wood, 3.2);
  if (kind === "slingshot") return line(-2, 0, 7, 0, INK.wood, 3) + ink(`M${at(14, -5)}L${at(7, 0)}L${at(14, 5)}`, INK.wood, 2.6) + ink(`M${at(14, -5)}L${at(9, 0)}L${at(14, 5)}`, INK.steel, 1);
  if (kind === "balloon") { const c = xy(7, 0); return balloonSvg(c[0], c[1]); }
  if (kind === "lasso") { const c = xy(7, 3); return lassoSvg(c[0], c[1], 5.5); }
  if (kind === "bigcage") { const c = xy(14, 0); return cageSvg(c[0], c[1], 20, 20); }
  if (kind === "blaster") return line(0, 0, 11, 0, INK.iron, 3.6) + line(1, 0, -1, 5, INK.iron, 3) + `<circle cx="${at(12.5, 0).split(" ")[0]}" cy="${at(12.5, 0).split(" ")[1]}" r="1.7" fill="${INK.bolt}"/>`;
  if (kind === "bazooka") return line(-9, -3, 14, -3, INK.iron, 6.5) + line(2, -1, 1, 5, INK.iron, 3) + line(14, -3, 15, -3, INK.dark, 6.5);
  return "";
}

// What sets one figure apart from another: things about its body, drawn on
// top of the plain figure. (The user asked on 14 Dec 2026 for every one of
// the crew to have a defining physical feature.)
//   thick: how many times thicker than usual its lines are
//   head:  how many times bigger than usual its head is
//   hair:  "spikes" (three spikes on top), "ponytail" (a long tail behind)
//          or "curl" (one curl on top)
//   glasses: round glasses
//   belly: a round tummy
// (Hair, glasses and the tummy were the first try. The user did not want
// those, and chose features of build instead, on 14 Dec 2026:)
//   legs:  how many times longer than usual its legs are (used by poseFor)
//   lean:  how far forward it leans (used by poseFor)
//   headShape: "egg" for a head taller than it is wide
//   shoulders: a short bar across the top of its body
//   hands: "mitts" for big round hands
//   feet:  "big" for big feet
// p: the pose. colour: its colour. edge: a dark edge colour, or nothing.
function featureSvg(p, f, colour, edge, headR) {
  const dx = p.head[0] - p.neck[0], dy = p.head[1] - p.neck[1], len = Math.hypot(dx, dy) || 1;
  const up = [dx / len, dy / len], front = [-up[1], up[0]];
  // A place measured from the middle of the head: so far forward, so far up.
  const at = (a, b) => n(p.head[0] + front[0] * a + up[0] * b) + " " + n(p.head[1] + front[1] * a + up[1] * b);
  const line = (d, width) => (edge ? `<path d="${d}" fill="none" stroke="${edge}" stroke-width="${width + 1.6}" stroke-linecap="round" stroke-linejoin="round"/>` : "")
    + `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const rim = edge ? ` stroke="${edge}" stroke-width="0.9" stroke-linejoin="round"` : "";
  const out = { under: "", over: "" };
  if (f.hair === "ponytail") out.under += line(`M${at(-headR * 0.6, headR * 0.5)}Q${at(-headR - 7, headR * 0.9)} ${at(-headR - 5, -headR - 9)}`, 2.6);
  if (f.hair === "curl") out.over += line(`M${at(0, headR - 0.5)}Q${at(-3, headR + 7)} ${at(2.5, headR + 6)}Q${at(6, headR + 4.5)} ${at(3.5, headR + 2.5)}`, 2.1);
  if (f.hair === "spikes") {
    [-0.75, -0.1, 0.55].forEach((a) => {
      const edgeAt = (ang, r) => at(Math.sin(ang) * r, Math.cos(ang) * r);
      out.over += `<path d="M${edgeAt(a - 0.34, headR - 0.6)}L${edgeAt(a - 0.1, headR + 7)}L${edgeAt(a + 0.34, headR - 0.6)}Z" fill="${colour}"${rim}/>`;
    });
  }
  if (f.glasses) {
    [1, 5.4].forEach((a) => { const c = at(a, 0.8).split(" "); out.over += `<circle cx="${c[0]}" cy="${c[1]}" r="2.3" fill="#f5f7fa" stroke="#15181d" stroke-width="1"/>`; });
    out.over += `<path d="M${at(3.2, 0.8)}h0" stroke="#15181d" stroke-width="1" stroke-linecap="round"/>`;
  }
  if (f.shoulders) {
    const tx = p.neck[0] - p.hip[0], ty = p.neck[1] - p.hip[1], tl = Math.hypot(tx, ty) || 1, side = [-ty / tl, tx / tl], w = 5.2;
    out.under += line(`M${n(p.neck[0] - side[0] * w)} ${n(p.neck[1] - side[1] * w)}L${n(p.neck[0] + side[0] * w)} ${n(p.neck[1] + side[1] * w)}`, f.lineWidth || 3.2);
  }
  if (f.hands === "mitts") p.hands.forEach((h) => { out.over += `<circle cx="${n(h[0])}" cy="${n(h[1])}" r="3" fill="${colour}"${rim}/>`; });
  if (f.feet === "big") p.feet.forEach((q) => { out.over += line(`M${n(q[0] - 0.5)} ${n(q[1] - 0.4)}h5.5`, (f.lineWidth || 3.2) + 0.8); });
  if (f.belly) {
    const tx = p.neck[0] - p.hip[0], ty = p.neck[1] - p.hip[1], tl = Math.hypot(tx, ty) || 1, v = [tx / tl, ty / tl], side = [-v[1], v[0]];
    const cx = (p.hip[0] + p.neck[0]) / 2 - v[0] * 1.5 + side[0] * 2.4, cy = (p.hip[1] + p.neck[1]) / 2 - v[1] * 1.5 + side[1] * 2.4;
    out.belly = `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="5.8" ry="${n(Math.min(7.2, tl * 0.48))}" transform="rotate(${n((Math.atan2(v[0], -v[1]) * 180) / Math.PI)} ${n(cx)} ${n(cy)})" fill="${colour}"${rim}/>`;
  }
  return out;
}

// The drawing, as SVG. at: { x, y } where the spot between his feet goes,
// facing (1 right, -1 left), rot (degrees) about a point "pivot" above his
// feet, weapon (a name, or nothing), colour, scale (size), features (see
// featureSvg), outline (a dark edge, for pale walls).
function svg(p, at) {
  const pt = (q) => n(q[0]) + " " + n(q[1]), colour = at.colour || COLOR, f = at.features || {};
  const width = n(LINE * (f.thick || 1)), headR = n(HEAD_R * (f.head || 1));
  const d = `M${pt(p.feet[0])}L${pt(p.knees[0])}L${pt(p.hip)}L${pt(p.knees[1])}L${pt(p.feet[1])}`
    + `M${pt(p.hip)}L${pt(p.neck)}`
    + `M${pt(p.hands[0])}L${pt(p.elbows[0])}L${pt(p.neck)}L${pt(p.elbows[1])}L${pt(p.hands[1])}`;
  const edge = at.outline ? `<path d="${d}" fill="none" stroke="${at.outline}" stroke-width="${n(width + 1.8)}" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  const extra = at.features ? featureSvg(p, { ...f, lineWidth: width }, colour, at.outline || null, headR) : { under: "", over: "" };
  const hdx = p.head[0] - p.neck[0], hdy = p.head[1] - p.neck[1];
  const turn = n((Math.atan2(hdx, -hdy) * 180) / Math.PI);
  const headAt = (r, fill) => (f.headShape === "egg"
    ? `<ellipse cx="${n(p.head[0])}" cy="${n(p.head[1])}" rx="${n(r * 0.84)}" ry="${n(r * 1.2)}" transform="rotate(${turn} ${n(p.head[0])} ${n(p.head[1])})" fill="${fill}"/>`
    : `<circle cx="${n(p.head[0])}" cy="${n(p.head[1])}" r="${n(r)}" fill="${fill}"/>`);
  return `<g transform="translate(${n(at.x)} ${n(at.y)}) rotate(${n(at.rot || 0)} 0 ${n(-(at.pivot || 0))}) scale(${(at.facing < 0 ? -1 : 1) * (at.scale || 1)} ${at.scale || 1})">`
    + (at.weapon ? weaponSvg(at.weapon, p.hands[0], p.weapon) : "") + extra.under + edge + (at.outline ? headAt(headR + 0.9, at.outline) : "")
    + `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
    + (extra.belly || "")
    + headAt(headR, colour) + extra.over + `</g>`;
}

// A word or two above him.
function words(text, x, y) {
  return text ? `<text x="${n(x)}" y="${n(y)}" text-anchor="middle" font-family="Menlo,monospace" font-size="10" fill="#ffffff" stroke="#000000" stroke-width="2.5" paint-order="stroke">${text}</text>` : "";
}

export const figure = { featureSvg, poseFor, boltSvg, rocketSvg, INK, bombSvg, netSvg, cageSvg, arrowSvg, boomerangSvg, pelletSvg, balloonSvg, splashSvg, lassoSvg, COLOR, POSES, THIGH, SHIN, UPPER, FORE, HEAD_R, LINE, LEG_K, bend, pose, svg, weaponSvg, words, n };

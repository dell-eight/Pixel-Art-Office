/**
 * The Pocket Engineer Studio office, designed with Lemo's "16-bit Pixel RPG" style: one open-plan floor drawn into a small native
 * framebuffer of palette indices (384 x 240), one indexed palette, ordered (Bayer) dither for every gradient, sprites with a 1 px
 * ink outline and light from the upper left, scaled up with nearest-neighbour. Treatment: assets/office-art/TREATMENT.md.
 *
 * Pure drawing code with no imports, so the app (OfficeMap) and Lemo's review page run the same function.
 */

export const W = 384;
export const H = 240;

export type Dept = "director" | "research" | "script" | "animation" | "editing" | "thumbnail" | "publishing" | "analytics" | "finance";
export const ORDER: readonly Dept[] = ["director", "research", "script", "animation", "editing", "thumbnail", "publishing", "analytics", "finance"];

/** a desk cell (also the clickable area) */
export const CELL_W = 84;
export const CELL_H = 58;
export const cellOrigin = (i: number): [number, number] => [132 + (i % 3) * 84, 56 + Math.floor(i / 3) * 61];

export const PLATE: Record<Dept, string> = {
  director: "DIRECTOR",
  research: "RESEARCH",
  script: "SCRIPTS",
  animation: "ANIMATION",
  editing: "EDITING",
  thumbnail: "THUMBNAILS",
  publishing: "PUBLISHING",
  analytics: "ANALYTICS",
  finance: "FINANCE",
};

// ---------------------------------------------------------------- palette (indexed; 0 is transparent)
const PAL = {
  none: "#000000",
  ink: "#0b1220",
  navy: "#101827",
  navy2: "#162033",
  navy3: "#1d2a40",
  line: "#2a3850",
  slate: "#64748b",
  muted: "#94a3b8",
  white: "#f8fafc",
  orange: "#ff5a1f",
  orangeD: "#c2410c",
  orangeL: "#ff9a5c",
  blue: "#168bff",
  blueD: "#0b4f9a",
  blueL: "#5cb8ff",
  green: "#22c55e",
  greenD: "#15803d",
  amber: "#fbbf24",
  amberD: "#b45309",
  skin: "#f2c9a0",
  skinD: "#d49a6a",
  hairD: "#3b2214",
  hairL: "#8b5a2b",
  wood: "#a8743f",
  woodL: "#c8935a",
  woodD: "#6b4526",
  paper: "#e2e8f0",
  purple: "#7c5cff",
  purpleD: "#4c34b0",
  teal: "#2dd4bf",
  red: "#f87171",
  floorA: "#c49a68",
  floorB: "#b88a58",
  floorC: "#9c7248",
  sky1: "#3f78b5",
  sky2: "#8fb8dc",
  sky3: "#d3e6f5",
  far: "#5b7aa0",
  near: "#2a3b57",
  rug: "#8f2d3a",
  rugD: "#5e1f2b",
  sofa: "#3f4f6b",
  sofaL: "#566a8c",
  wall: "#1a2538",
} as const;
type Col = keyof typeof PAL;
const NAMES = Object.keys(PAL) as Col[];
const C = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<Col, number>;
const RGB = NAMES.map((n) => {
  const h = PAL[n];
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] as const;
});

/** 4 x 4 Bayer matrix: the only way this scene makes a gradient. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// ---------------------------------------------------------------- 3 x 5 pixel font
const GLYPHS: Record<string, string> = {
  A: "010101111101101", B: "110101110101110", C: "011100100100011", D: "110101101101110", E: "111100110100111", F: "111100110100100",
  G: "011100101101011", H: "101101111101101", I: "111010010010111", J: "001001001101010", K: "101101110101101", L: "100100100100111",
  M: "101111111101101", N: "110101101101101", O: "010101101101010", P: "110101110100100", Q: "010101101111011", R: "110101110101101",
  S: "011100010001110", T: "111010010010010", U: "101101101101111", V: "101101101101010", W: "101101111111101", X: "101101010101101",
  Y: "101101010010010", Z: "111001010100111", "0": "111101101101111", "1": "010110010010111", "2": "110001010100111", "3": "110001010001110",
  "4": "101101111001001", "5": "111100110001110", "6": "011100111101111", "7": "111001010010010", "8": "111101111101111", "9": "111101111001110",
  "-": "000000111000000",
};

// ---------------------------------------------------------------- framebuffer
class Layer {
  readonly px: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Uint8Array(w * h);
  }
  set(x: number, y: number, c: number) {
    x |= 0;
    y |= 0;
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  get(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : 0;
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  box(x: number, y: number, w: number, h: number, c: number) {
    this.rect(x, y, w, 1, c);
    this.rect(x, y + h - 1, w, 1, c);
    this.rect(x, y, 1, h, c);
    this.rect(x + w - 1, y, 1, h, c);
  }
  /** blend two colours with an ordered dither; level 0..16 is how much of `b` */
  dither(x: number, y: number, w: number, h: number, a: number, b: number, level: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, BAYER[((y + j) & 3) * 4 + ((x + i) & 3)] < level ? b : a);
  }
  gradient(x: number, y: number, w: number, h: number, a: number, b: number) {
    for (let j = 0; j < h; j++) this.dither(x, y + j, w, 1, a, b, Math.round((j / Math.max(1, h - 1)) * 16));
  }
  disc(cx: number, cy: number, r: number, c: number) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + r * 0.6) this.set(cx + i, cy + j, c);
  }
  text(s: string, x: number, y: number, c: number) {
    let cx = x;
    for (const ch of s) {
      const g = GLYPHS[ch];
      if (g) for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) if (g[r * 3 + k] === "1") this.set(cx + k, y + r, c);
      cx += 4;
    }
  }
  /** a copy with a 1 px ink outline around every opaque pixel */
  outlined(ink: number): Layer {
    const o = new Layer(this.w, this.h);
    o.px.set(this.px);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.px[y * this.w + x]) continue;
      if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) o.px[y * this.w + x] = ink;
    }
    return o;
  }
  blit(src: Layer, x: number, y: number) {
    for (let j = 0; j < src.h; j++) for (let i = 0; i < src.w; i++) {
      const c = src.px[j * src.w + i];
      if (c) this.set(x + i, y + j, c);
    }
  }
}

/** a tiny deterministic random so the skyline never changes between frames */
const rnd = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---------------------------------------------------------------- workers
interface Look {
  shirt: Col;
  shirtD: Col;
  hair: Col;
  style: "short" | "bun" | "long" | "cap" | "spikes";
  extra?: "glasses" | "headset";
}
const LOOKS: Record<Dept, Look> = {
  director: { shirt: "orange", shirtD: "orangeD", hair: "hairD", style: "short", extra: "glasses" },
  research: { shirt: "teal", shirtD: "greenD", hair: "hairL", style: "bun" },
  script: { shirt: "purple", shirtD: "purpleD", hair: "hairD", style: "long", extra: "glasses" },
  animation: { shirt: "green", shirtD: "greenD", hair: "hairL", style: "spikes" },
  editing: { shirt: "blue", shirtD: "blueD", hair: "hairD", style: "short", extra: "headset" },
  thumbnail: { shirt: "amber", shirtD: "amberD", hair: "hairD", style: "cap" },
  publishing: { shirt: "red", shirtD: "orangeD", hair: "hairL", style: "long", extra: "headset" },
  analytics: { shirt: "blueL", shirtD: "blueD", hair: "hairD", style: "short", extra: "glasses" },
  finance: { shirt: "amberD", shirtD: "woodD", hair: "hairL", style: "short" },
};

/** The seated worker, upper body, 16 x 18, facing the viewer. Arms type in two frames. */
function worker(look: Look, frame: number): Layer {
  const s = new Layer(16, 18);
  const shirt = C[look.shirt];
  const shirtD = C[look.shirtD];
  const h = C[look.hair];
  s.rect(3, 10, 10, 8, shirt);
  s.rect(10, 10, 3, 8, shirtD);
  s.rect(1, 11, 3, 6, shirt);
  s.rect(12, 11, 3, 6, shirtD);
  s.rect(6, 10, 4, 1, C.skinD);
  const up = frame % 2 === 0;
  s.rect(2, up ? 16 : 17, 3, 2, C.skin);
  s.rect(11, up ? 17 : 16, 3, 2, C.skinD);
  s.rect(4, 2, 8, 8, C.skin);
  s.rect(10, 3, 2, 7, C.skinD);
  s.set(6, 6, C.ink);
  s.set(9, 6, C.ink);
  s.rect(7, 8, 2, 1, C.skinD);
  switch (look.style) {
    case "short":
      s.rect(4, 1, 8, 3, h);
      s.rect(3, 3, 1, 3, h);
      break;
    case "bun":
      s.rect(4, 1, 8, 3, h);
      s.rect(3, 3, 1, 4, h);
      s.rect(7, 0, 2, 1, h);
      break;
    case "long":
      s.rect(4, 1, 8, 3, h);
      s.rect(3, 3, 2, 8, h);
      s.rect(11, 3, 2, 8, h);
      break;
    case "spikes":
      s.rect(4, 2, 8, 2, h);
      for (const x of [5, 8, 11]) s.set(x, 1, h);
      s.set(7, 0, h);
      s.set(10, 0, h);
      s.set(3, 3, h);
      break;
    case "cap":
      s.rect(3, 1, 10, 3, C.orange);
      s.rect(4, 0, 8, 1, C.orange);
      s.rect(10, 4, 5, 1, C.orangeD);
      break;
  }
  if (look.extra === "glasses") {
    s.rect(5, 5, 3, 2, C.ink);
    s.rect(8, 5, 3, 2, C.ink);
    s.set(6, 5, C.blueL);
    s.set(9, 5, C.blueL);
  }
  if (look.extra === "headset") {
    s.rect(3, 4, 1, 4, C.slate);
    s.rect(12, 4, 1, 4, C.slate);
    s.rect(4, 1, 8, 1, C.slate);
    s.rect(3, 8, 3, 1, C.slate);
  }
  return s.outlined(C.ink);
}

// ---------------------------------------------------------------- the building shell
function shell(fb: Layer, f: number, t: number) {
  fb.rect(0, 0, W, 52, C.wall);
  fb.dither(0, 0, W, 52, C.wall, C.navy3, 4);

  // six tall windows over the skyline
  const paneW = 56;
  for (let n = 0; n < 6; n++) {
    const x0 = 4 + n * (paneW + 8);
    if (x0 + paneW > W) break;
    fb.rect(x0 - 1, 4, paneW + 2, 42, C.ink);
    fb.gradient(x0, 5, paneW, 20, C.sky1, C.sky2);
    fb.gradient(x0, 25, paneW, 20, C.sky2, C.sky3);
    for (let x = 0; x < paneW; x += 5) {
      const hh = 10 + Math.floor(rnd(n * 17 + x) * 16);
      fb.rect(x0 + x, 45 - hh, 5, hh, C.far);
      fb.dither(x0 + x, 45 - hh, 5, 3, C.far, C.sky2, 8);
    }
    for (let x = 0; x < paneW; x += 8) {
      const hh = 6 + Math.floor(rnd(n * 31 + x + 9) * 14);
      fb.rect(x0 + x, 45 - hh, 8, hh, C.near);
      fb.rect(x0 + x, 45 - hh, 8, 1, C.line);
      for (let wy = 45 - hh + 2; wy < 44; wy += 3) for (let wx = 1; wx < 7; wx += 3) {
        if (rnd(n * 101 + x * 7 + wy * 13 + wx + (f >> 1)) > 0.78) fb.set(x0 + x + wx, wy, C.amber);
      }
    }
    const cx = x0 + ((n * 13 + t) % (paneW - 8)); // clouds drift slowly across the glass
    fb.rect(cx, 9 + (n % 3) * 4, 7, 1, C.white);
    fb.rect(cx + 1, 10 + (n % 3) * 4, 5, 1, C.sky3);
    // a red aircraft beacon blinking on a rooftop
    if (((t >> 1) + n) % 3 === 0) fb.set(x0 + 16 + (n % 3) * 8, 45 - (6 + Math.floor(rnd(n * 31 + 16 + (n % 3) * 8 + 9) * 14)) - 1, C.red);
    fb.rect(x0 + (paneW >> 1), 5, 1, 40, C.ink);
    fb.rect(x0, 24, paneW, 1, C.ink);
    for (let g = 0; g < 8; g++) fb.set(x0 + 2 + g, 6 + g, C.sky3);
  }
  fb.rect(0, 46, W, 6, C.navy2);
  fb.rect(0, 46, W, 1, C.line);
  fb.rect(0, 51, W, 1, C.ink);

  // wall clock between two windows
  fb.disc(192, 7, 6, C.ink);
  fb.disc(192, 7, 5, C.white);
  // the hands show the real time
  const now = new Date();
  const hand = (turns: number, len: number) => {
    const a = turns * Math.PI * 2;
    for (let k = 1; k <= len; k++) fb.set(192 + Math.round(Math.sin(a) * k), 7 - Math.round(Math.cos(a) * k), C.ink);
  };
  hand(((now.getHours() % 12) + now.getMinutes() / 60) / 12, 2);
  hand(now.getMinutes() / 60, 4);
  fb.set(192, 7, C.red);

  // EXIT sign
  fb.rect(354, 1, 22, 9, C.ink);
  fb.rect(355, 2, 20, 7, C.greenD);
  fb.text("EXIT", 359, 3, C.white);

  // floor: warm planks with staggered joints and a light pool near the windows
  for (let y = 52; y < H; y++) {
    const row = (y - 52) >> 3;
    for (let x = 0; x < W; x++) {
      const joint = (x + row * 19) % 48 === 0;
      let c = row & 1 ? C.floorA : C.floorB;
      if ((y - 52) % 8 === 7 || joint) c = C.floorC;
      fb.px[y * W + x] = c;
    }
  }
  for (let y = 52; y < 80; y++) for (let x = 0; x < W; x++) {
    if (BAYER[(y & 3) * 4 + (x & 3)] < ((80 - y) >> 2) && fb.px[y * W + x] !== C.floorC) fb.px[y * W + x] = C.floorA;
  }
}

// ---------------------------------------------------------------- lounge and kitchen (left side)
function sofa(L: Layer, x: number, y: number, w: number) {
  L.rect(x, y, w, 10, C.sofa);
  L.rect(x, y, w, 2, C.sofaL);
  L.rect(x - 3, y + 4, 4, 12, C.sofa);
  L.rect(x + w - 1, y + 4, 4, 12, C.sofa);
  L.rect(x, y + 10, w, 6, C.sofaL);
  L.rect(x, y + 10, w, 1, C.navy3);
  L.rect(x + (w >> 1), y + 10, 1, 6, C.navy3);
}
function plant(L: Layer, x: number, y: number, f: number) {
  L.rect(x, y + 8, 8, 6, C.orangeD);
  L.rect(x, y + 8, 8, 1, C.orange);
  L.disc(x + 4, y + 3, 5, C.greenD);
  L.disc(x + 3, y + 2, 4, C.green);
  L.set(x + 7 + (f & 1), y, C.green);
}
function lounge(fb: Layer, f: number, t: number) {
  const L = new Layer(128, 184);
  // rug
  L.rect(14, 24, 84, 62, C.rugD);
  L.rect(16, 26, 80, 58, C.rug);
  for (let y = 28; y < 82; y += 4) for (let x = 18; x < 94; x += 6) L.set(x + ((y >> 2) & 1) * 3, y, C.orangeL);
  L.box(20, 30, 72, 48, C.rugD);
  // back sofa, coffee table, front sofa
  sofa(L, 28, 12, 54);
  L.rect(32, 42, 44, 14, C.woodD);
  L.rect(32, 42, 44, 2, C.woodL);
  L.rect(36, 45, 10, 6, C.paper);
  L.rect(52, 45, 8, 4, C.amber);
  L.rect(62, 46, 5, 3, C.white);
  sofa(L, 28, 68, 54);
  // floor lamp with a light pool
  L.rect(104, 20, 2, 36, C.slate);
  L.rect(100, 14, 10, 8, C.amber);
  L.rect(100, 14, 10, 2, C.orangeL);
  L.rect(101, 56, 8, 2, C.slate);
  // whiteboard on wheels (sticky notes)
  L.rect(82, 98, 40, 26, C.ink);
  L.rect(83, 99, 38, 24, C.white);
  const notes: [number, number, Col][] = [[86, 102, "amber"], [96, 102, "orangeL"], [106, 102, "blueL"], [86, 112, "green"], [96, 112, "amber"], [110, 112, "orangeL"]];
  notes.forEach(([x, y, c], n) => {
    L.rect(x, y + (n === 1 ? f % 2 : 0), 8, 7, C[c]);
    L.rect(x + 1, y + 2 + (n === 1 ? f % 2 : 0), 5, 1, C.slate);
  });
  L.rect(100, 124, 2, 8, C.slate);
  L.rect(94, 132, 14, 2, C.slate);
  // a cat asleep on the rug: it breathes, flicks its tail and dreams
  const br = (t >> 1) & 1;
  const tail = (t >> 2) & 1;
  L.rect(80, 48 - br, 10, 4 + br, C.orangeL);
  L.rect(80, 48 - br, 10, 1, C.amber);
  L.rect(90, 47, 4, 4, C.orangeL);
  L.set(90, 46, C.orangeD);
  L.set(93, 46, C.orangeD);
  L.set(92, 49, C.ink);
  L.set(79 - tail, 51, C.orangeD);
  L.set(78 - tail, 50 + tail, C.orangeD);
  if (t % 8 < 5) L.text("Z", 94 + (t % 4), 40 - (t % 8), C.white);
  plant(L, 2, 18, f);
  plant(L, 2, 96, f + 1);
  // coat stand
  L.rect(118, 62, 2, 28, C.woodD);
  L.rect(113, 62, 12, 2, C.woodD);
  L.rect(114, 64, 5, 8, C.red);
  L.rect(120, 66, 4, 7, C.blueL);

  // kitchenette: fridge, counter, coffee machine
  L.rect(4, 142, 18, 34, C.paper);
  L.rect(4, 142, 18, 2, C.white);
  L.rect(4, 156, 18, 1, C.slate);
  L.rect(18, 146, 1, 6, C.slate);
  L.rect(18, 161, 1, 8, C.slate);
  L.rect(26, 156, 52, 22, C.woodD);
  L.rect(26, 154, 52, 3, C.woodL);
  L.rect(28, 160, 14, 16, C.wood);
  L.rect(44, 160, 14, 16, C.wood);
  L.rect(60, 160, 16, 16, C.wood);
  L.rect(32, 144, 12, 10, C.slate);
  L.rect(32, 144, 12, 2, C.muted);
  L.rect(36, 150, 4, 3, C.orange);
  // steam curls up from the coffee machine
  for (let k = 0; k < 4; k++) L.set(38 + Math.round(Math.sin((t + k * 2) * 0.9)), 143 - ((t + k * 2) % 8), k < 2 ? C.white : C.muted);
  L.rect(52, 150, 6, 4, C.paper);
  L.rect(62, 146, 10, 8, C.ink);
  L.rect(64, 148, 6, 4, C.blueD);
  // water cooler
  L.rect(100, 148, 12, 28, C.ink);
  L.rect(101, 156, 10, 20, C.paper);
  L.rect(103, 136, 6, 14, C.blueL);
  L.rect(103, 136, 6, 2, C.white);
  L.set(108 - (f & 1), 164, C.blue);
  // bin
  L.rect(84, 162, 10, 14, C.slate);
  L.rect(84, 162, 10, 2, C.muted);

  fb.blit(L.outlined(C.ink), 0, 56);
}

// ---------------------------------------------------------------- one desk
function desk(fb: Layer, dept: Dept, i: number, frame: number, _count: number, hover: boolean, away: boolean) {
  const [ox, oy] = cellOrigin(i);
  const L = new Layer(CELL_W, CELL_H);
  const f = frame & 3;

  // a soft shadow on the floor (drawn straight onto the floor, so it does not get an outline)
  for (let y = 44; y < 52; y++) for (let x = 3; x < 47; x++) {
    const px = ox + x;
    const py = oy + y;
    if (BAYER[(py & 3) * 4 + (px & 3)] < 5) fb.set(px, py, C.floorC);
  }

  // chair, then the worker behind the desk
  L.rect(7, 12, 18, 14, C.navy3);
  L.rect(7, 12, 18, 2, C.line);
  if (!away) L.blit(worker(LOOKS[dept], f), 8, 8);

  // desk: top, front panel with a drawer, legs
  L.rect(3, 25, 42, 4, C.woodL);
  L.rect(3, 25, 42, 1, C.orangeL);
  L.rect(3, 29, 42, 12, C.wood);
  L.rect(3, 29, 42, 1, C.woodD);
  L.rect(5, 41, 3, 6, C.woodD);
  L.rect(40, 41, 3, 6, C.woodD);
  L.rect(28, 31, 14, 8, C.woodD);
  L.rect(33, 34, 4, 2, C.amber);
  // keyboard, typing hands, mug
  L.rect(10, 25, 14, 2, C.slate);
  L.rect(10, 25, 14, 1, C.muted);
  L.rect(11 + (f % 2) * 9, 24, 2, 1, C.skin);
  L.rect(5, 22, 3, 3, C.paper);
  L.set(8, 23, C.paper);
  // monitor on the desk, beside the worker
  L.rect(26, 11, 16, 13, C.ink);
  L.rect(27, 12, 14, 10, C.blueD);
  for (let r = 0; r < 4; r++) L.rect(29, 13 + r * 2, 4 + ((r * 3 + f) % 6), 1, r === f ? C.orange : C.blueL);
  L.rect(32, 24, 4, 2, C.ink);

  props(L, dept, f);

  fb.blit(L.outlined(C.ink), ox, oy);


  if (hover) {
    fb.box(ox - 2, oy - 7, CELL_W - 1, CELL_H + 7, C.orange);
    fb.box(ox - 1, oy - 6, CELL_W - 3, CELL_H + 5, C.orangeD);
  }
}

/** What stands beside each desk: one unmistakable thing with a little idle motion. Local to the desk cell, area x 50..82. */
function props(L: Layer, dept: Dept, f: number) {
  const X = 50;
  switch (dept) {
    case "director": {
      L.rect(X, 8, 30, 20, C.wood);
      L.dither(X + 1, 9, 28, 18, C.wood, C.woodD, 4);
      const cards: [number, number, Col][] = [[3, 11, "white"], [11, 12, "orange"], [19, 11, "blueL"], [5, 19, "green"], [14, 19, "amber"]];
      cards.forEach(([x, y, c], n) => {
        L.rect(X + x, y + (n === 1 ? f % 2 : 0), 7, 5, C[c]);
        L.set(X + x + 3, y + (n === 1 ? f % 2 : 0), C.red);
      });
      L.rect(X + 14, 28, 2, 14, C.woodD);
      L.rect(X + 8, 42, 14, 2, C.woodD);
      L.rect(X + 22, 36, 8, 8, C.woodD);
      L.rect(X + 22, 28, 8, 8, C.amber);
      L.rect(X + 22, 28, 3, 8, C.orangeL);
      if (f === 1 || f === 3) L.set(X + 23 + f, 26, C.white);
      break;
    }
    case "research": {
      L.rect(X, 4, 30, 42, C.woodD);
      for (const sy of [6, 17, 28, 39]) L.rect(X + 2, sy, 26, 8, C.ink);
      const cols: Col[] = ["orange", "blue", "amber", "green", "paper", "purple", "red"];
      for (let r = 0; r < 4; r++) for (let n = 0; n < 8; n++) L.rect(X + 3 + n * 3, 7 + r * 11 + (n % 2), 2, 6 - (n % 2), C[cols[(n + r * 2) % cols.length]]);
      L.rect(X + 3 + ((f * 3) % 8) * 3, 5, 2, 1, C.white);
      break;
    }
    case "script": {
      L.rect(X + 14, 12, 2, 32, C.slate);
      L.rect(X + 6, 4, 18, 9, C.amber);
      L.rect(X + 6, 4, 18, 3, C.orangeL);
      L.rect(X + 8, 44, 14, 2, C.slate);
      L.rect(X + 22, 34, 10, 10, C.paper);
      L.rect(X + 22, 33, 10, 1, C.white);
      L.rect(X + 24, 37, 6, 1, C.slate);
      L.rect(X + 23, 26 - (f % 4), 8, 6, C.white);
      L.rect(X + 24, 28 - (f % 4), 6, 1, C.slate);
      break;
    }
    case "animation": {
      const gx = X + 17;
      const gy = 28;
      L.disc(gx, gy, 11, C.slate);
      for (let t = 0; t < 8; t++) {
        const a = ((t + f / 4) / 8) * Math.PI * 2;
        L.rect(gx + Math.round(Math.cos(a) * 12) - 1, gy + Math.round(Math.sin(a) * 12) - 1, 3, 3, C.slate);
      }
      L.disc(gx, gy, 8, C.muted);
      L.disc(gx, gy, 4, C.orange);
      L.disc(gx, gy, 1, C.navy);
      L.rect(X + 2, 4, 16, 10, C.blueD);
      L.rect(X + 5, 7, 5, 4, C.paper);
      L.rect(X + 12, 7, 3, 4, C.orange);
      break;
    }
    case "editing": {
      L.rect(X, 4, 32, 18, C.navy3);
      L.rect(X + 2, 7, 14, 3, C.blue);
      L.rect(X + 17, 7, 10, 3, C.orange);
      L.rect(X + 2, 11, 8, 3, C.green);
      L.rect(X + 11, 11, 17, 3, C.blueL);
      L.rect(X + 2, 15, 22, 3, C.amber);
      L.rect(X + 3 + ((f * 7) % 26), 5, 1, 16, C.white);
      for (const sx of [X + 2, X + 18]) {
        L.rect(sx, 28, 10, 16, C.navy2);
        L.rect(sx, 28, 10, 1, C.line);
        L.disc(sx + 5, 34, f % 2 ? 3 : 2, C.slate);
        L.disc(sx + 5, 40, 1, C.muted);
      }
      break;
    }
    case "thumbnail": {
      L.rect(X + 4, 22, 2, 24, C.woodD);
      L.rect(X + 24, 22, 2, 24, C.woodD);
      L.rect(X + 14, 30, 2, 16, C.woodD);
      L.rect(X + 1, 6, 28, 22, C.wood);
      L.rect(X + 3, 8, 24, 18, C.blueL);
      L.dither(X + 3, 8, 24, 9, C.blueL, C.blue, 8);
      L.disc(X + 20, 13, 3, C.orange);
      L.rect(X + 3, 20, 24, 6, C.green);
      L.rect(X + 8, 18, 10, 3, C.greenD);
      if (f % 2 === 0) {
        L.set(X + 29 - f, 5, C.white);
        L.set(X + 28 - f, 5, C.amber);
      }
      break;
    }
    case "publishing": {
      L.rect(X + 2, 4, 26, 18, C.paper);
      L.rect(X + 2, 4, 26, 4, C.orange);
      for (let n = 0; n < 12; n++) L.rect(X + 4 + (n % 6) * 4, 10 + Math.floor(n / 6) * 5, 3, 3, n === 4 ? C.orange : C.slate);
      L.rect(X + 6, 30, 16, 10, C.blue);
      L.rect(X + 6, 30, 16, 3, C.blueL);
      L.rect(X + 12, 40, 4, 6, C.woodD);
      L.rect(X + 22, 26, 1, 8, C.slate);
      L.rect(X + 22, 26 + (f % 2), 5, 3, C.orange);
      const ax = X + ((f * 9) % 26);
      L.rect(ax, 24 - (f % 2), 5, 1, C.white);
      L.rect(ax + 1, 25 - (f % 2), 3, 1, C.paper);
      break;
    }
    case "analytics": {
      L.rect(X, 4, 32, 20, C.blueD);
      [4, 7, 5, 10, 7, 12, 9].forEach((h, n) => {
        const hh = Math.max(1, Math.min(13, h + (((n + f) % 3) - 1)));
        L.rect(X + 3 + n * 4, 21 - hh, 3, hh, n === 5 ? C.orange : C.blueL);
      });
      for (let x = 0; x < 26; x++) L.set(X + 3 + x, 12 - Math.round(Math.sin((x + f * 2) / 4) * 2 + x / 8), C.white);
      L.rect(X + 10, 44, 12, 2, C.slate);
      L.rect(X + 15, 38, 2, 6, C.slate);
      L.disc(X + 16, 32, 6, C.blue);
      L.rect(X + 10, 31, 12, 1, C.blueL);
      L.rect(X + 15 + (f % 2), 27, 2, 10, C.greenD);
      break;
    }
    case "finance": {
      L.rect(X, 20, 32, 2, C.woodD);
      for (let n = 0; n < 5; n++) {
        const h = 2 + ((n * 2) % 5);
        for (let k = 0; k < h; k++) L.rect(X + 2 + n * 6, 19 - k, 5, 1, k % 2 ? C.amber : C.amberD);
      }
      L.rect(X + 6, 26, 22, 20, C.slate);
      L.rect(X + 6, 26, 22, 2, C.muted);
      L.rect(X + 9, 31, 16, 12, C.navy3);
      L.disc(X + 16, 37, 4, C.slate);
      L.disc(X + 16, 37, 2, C.amber);
      L.rect(X + 22, 35, 2, 4, C.amber);
      L.set(X + 2 + (f % 5) * 6, 14, C.white);
      break;
    }
  }
}

// ---------------------------------------------------------------- the whole office
export interface OfficeOptions {
  counts?: Partial<Record<Dept, number>>;
  hover?: Dept | null;
  /** the people: who is away from their desk, where they walk, what they say */
  sim?: Sim;
}

const IMG: { data: ImageData | null } = { data: null };

/** Build the frame as palette indices. */
export function renderFrame(frame: number, opts: OfficeOptions = {}): Layer {
  const fb = new Layer(W, H);
  const f = frame & 3;
  shell(fb, f, frame);
  lounge(fb, f, frame);
  const sim = opts.sim;
  ORDER.forEach((d, i) => desk(fb, d, i, frame, opts.counts?.[d] ?? 0, opts.hover === d, !!sim?.actors[d].away));
  if (sim) drawPeople(fb, sim);
  return fb;
}

// ---------------------------------------------------------------- people: walking and talking
// The workers are simulated in code: each one sits at a desk, and sometimes stands up, walks along the lanes between the desks
// to a person, the coffee machine or the water cooler, says something in a pixel speech bubble, and walks back. Real studio
// events (a stage finished, a film done) send them to each other with real words; the idle wandering uses short ambient lines.

const LANES = [112, 173, 234]; // feet y of the three lanes (just in front of each row of desks)
const COLS = [124, 212, 296]; // vertical walkways: the gap left of the desks and the gaps between desk columns
const LEFT_X = 130;
const SPEED = 34; // px per second

const laneOf = (i: number) => LANES[Math.floor(i / 3)];
const seatPoint = (d: Dept): [number, number] => {
  const i = ORDER.indexOf(d);
  return [cellOrigin(i)[0] + 16, laneOf(i)];
};
const guestPoint = (d: Dept): [number, number] => {
  const i = ORDER.indexOf(d);
  return [cellOrigin(i)[0] + 60, laneOf(i)];
};
export const SPOTS = { coffee: [44, 234], cooler: [108, 234], sofa: [56, 150], board: [96, 190] } as const;

type Pt = [number, number];
const nearest = (arr: readonly number[], v: number) => arr.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), arr[0]);

/** the way from a to b: along a lane, down a walkway, along the next lane */
function route(a: Pt, b: Pt): Pt[] {
  const aLeft = a[0] < LEFT_X;
  const bLeft = b[0] < LEFT_X;
  if (aLeft && bLeft) return [b];
  if (aLeft) return [[COLS[0], nearest(LANES, b[1])], b];
  if (bLeft) return [[COLS[0], nearest(LANES, a[1])], b];
  if (Math.abs(a[1] - b[1]) < 2) return [b];
  const col = nearest(COLS.slice(1), (a[0] + b[0]) / 2);
  return [[col, a[1]], [col, b[1]], b];
}

type Task = { kind: "walk"; to: Pt; path?: Pt[] } | { kind: "say"; text: string; ms: number } | { kind: "wait"; ms: number } | { kind: "sit" };
export interface Actor {
  dept: Dept;
  away: boolean;
  x: number;
  y: number;
  dir: 1 | -1;
  moving: boolean;
  tasks: Task[];
  wait: number;
  bubble: { text: string; until: number; thought: boolean } | null;
  /** a standing bubble while the desk is busy (an AI desk call is running) */
  thinking: string | null;
}
export interface Sim {
  t: number;
  actors: Record<Dept, Actor>;
  timers: { at: number; run: () => void }[];
  nextIdle: number;
  /** ambient wandering is switched off when the page asks for it */
  ambient: boolean;
}

export function createSim(ambient = true): Sim {
  const actors = {} as Record<Dept, Actor>;
  for (const d of ORDER) {
    const [x, y] = seatPoint(d);
    actors[d] = { dept: d, away: false, x, y, dir: 1, moving: false, tasks: [], wait: 0, bubble: null, thinking: null };
  }
  return { t: 0, actors, timers: [], nextIdle: 3, ambient };
}

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9-]+/g, " ").trim().slice(0, 18);

function leave(a: Actor, tasks: Task[]) {
  a.tasks.push(...tasks);
}
const busy = (a: Actor) => a.away || a.tasks.length > 0;

/** `from` walks to `to`'s desk and says `line`; `to` answers with `reply`; `from` walks back and sits. */
export function visit(sim: Sim, from: Dept, to: Dept, line: string, reply?: string) {
  const a = sim.actors[from];
  const h = sim.actors[to];
  if (from === to) {
    a.bubble = { text: clean(line), until: sim.t + 2.4, thought: false };
    return;
  }
  const spot = guestPoint(to);
  leave(a, [
    { kind: "walk", to: spot },
    { kind: "say", text: line, ms: 1700 },
    ...(reply ? [{ kind: "wait", ms: 1700 } as Task] : []),
    { kind: "walk", to: seatPoint(from) },
    { kind: "sit" },
  ]);
  if (reply) {
    // the host answers once the visitor has arrived and spoken
    const arrive = sim.t + route(seatPoint(from), spot).reduce((s, p, i, arr) => s + Math.hypot(p[0] - (arr[i - 1]?.[0] ?? seatPoint(from)[0]), p[1] - (arr[i - 1]?.[1] ?? seatPoint(from)[1])), 0) / SPEED + 0.2;
    sim.timers.push({ at: arrive + 1.7, run: () => (h.bubble = { text: clean(reply), until: sim.t + 1.7, thought: false }) });
  }
}

/** a desk is busy (an AI call or a render is running): a thought bubble over it until cleared */
export function think(sim: Sim, dept: Dept, text: string | null) {
  sim.actors[dept].thinking = text ? clean(text) : null;
}

function idleAction(sim: Sim) {
  const free = ORDER.filter((d) => !busy(sim.actors[d]));
  if (free.length < 4) return;
  const pick = free[Math.floor(Math.random() * free.length)];
  const r = Math.random();
  if (r < 0.34) {
    leave(sim.actors[pick], [{ kind: "walk", to: [SPOTS.coffee[0], SPOTS.coffee[1]] }, { kind: "say", text: "COFFEE", ms: 1600 }, { kind: "wait", ms: 2600 }, { kind: "walk", to: seatPoint(pick) }, { kind: "sit" }]);
  } else if (r < 0.5) {
    leave(sim.actors[pick], [{ kind: "walk", to: [SPOTS.cooler[0], SPOTS.cooler[1]] }, { kind: "wait", ms: 2400 }, { kind: "walk", to: seatPoint(pick) }, { kind: "sit" }]);
  } else {
    const other = free.filter((d) => d !== pick);
    const to = other[Math.floor(Math.random() * other.length)];
    const pairs: [string, string][] = [["GOT A SEC", "SURE"], ["NICE WORK", "THANKS"], ["LUNCH", "LATER"], ["ANY NEWS", "NOT YET"], ["LOOKS GOOD", "AGREED"]];
    const [l, rr] = pairs[Math.floor(Math.random() * pairs.length)];
    visit(sim, pick, to, l, rr);
  }
}

/** Advance the people by `dt` seconds. */
export function stepSim(sim: Sim, dt: number) {
  sim.t += dt;
  sim.timers = sim.timers.filter((tm) => {
    if (tm.at <= sim.t) {
      tm.run();
      return false;
    }
    return true;
  });
  if (sim.ambient && sim.t >= sim.nextIdle) {
    idleAction(sim);
    sim.nextIdle = sim.t + 4 + Math.random() * 6;
  }
  for (const a of Object.values(sim.actors)) {
    if (a.bubble && a.bubble.until <= sim.t) a.bubble = null;
    a.moving = false;
    if (a.wait > 0) {
      a.wait -= dt * 1000;
      continue;
    }
    const task = a.tasks[0];
    if (!task) continue;
    if (task.kind === "walk") {
      if (!a.away) {
        a.away = true;
        [a.x, a.y] = seatPoint(a.dept);
      }
      let left = SPEED * dt;
      task.path ??= route([a.x, a.y], task.to);
      while (task.path.length && left > 0) {
        const p = task.path[0];
        const dx = p[0] - a.x;
        const dy = p[1] - a.y;
        const d = Math.hypot(dx, dy);
        if (d <= left) {
          a.x = p[0];
          a.y = p[1];
          left -= d;
          if (dx) a.dir = dx > 0 ? 1 : -1;
          task.path.shift();
          continue;
        }
        a.x += (dx / d) * left;
        a.y += (dy / d) * left;
        if (dx) a.dir = dx > 0 ? 1 : -1;
        a.moving = true;
        left = 0;
        break;
      }
      if (!task.path.length) a.tasks.shift();
      else a.moving = true;
    } else if (task.kind === "say") {
      a.bubble = { text: clean(task.text), until: sim.t + task.ms / 1000, thought: false };
      a.wait = task.ms;
      a.tasks.shift();
    } else if (task.kind === "wait") {
      a.wait = task.ms;
      a.tasks.shift();
    } else {
      a.away = false;
      a.tasks.shift();
    }
  }
}

/** a person standing or walking: the seated rig plus legs, 4-frame walk cycle */
function walker(look: Look, step: number, moving: boolean): Layer {
  const body = worker(look, 0);
  const s = new Layer(16, 30);
  const legs = new Layer(16, 30);
  const k = moving ? step & 3 : 0;
  const left = k === 1 ? 2 : k === 3 ? -1 : 0;
  const right = k === 3 ? 2 : k === 1 ? -1 : 0;
  legs.rect(4, 18, 3, 8 + (k === 1 ? -1 : 0), C.navy3);
  legs.rect(9, 18, 3, 8 + (k === 3 ? -1 : 0), C.navy3);
  legs.rect(4 + left, 26 + (k === 1 ? -1 : 0), 4, 2, C.ink);
  legs.rect(9 + right, 26 + (k === 3 ? -1 : 0), 4, 2, C.ink);
  s.blit(legs.outlined(C.ink), 0, 0);
  s.blit(body, 0, 0);
  return s;
}

function bubble(fb: Layer, text: string, cx: number, bottom: number, thought: boolean) {
  const w = text.length * 4 + 3;
  const x = Math.max(1, Math.min(W - w - 1, cx - (w >> 1)));
  const y = bottom - 9;
  fb.rect(x, y, w, 9, C.ink);
  fb.rect(x + 1, y + 1, w - 2, 7, C.white);
  fb.text(text, x + 2, y + 2, C.ink);
  // the tail
  const tx = Math.max(x + 2, Math.min(x + w - 4, cx));
  if (thought) {
    fb.set(tx, y + 10, C.white);
    fb.set(tx - 1, y + 12, C.white);
    fb.set(tx, y + 10, C.ink);
  } else {
    fb.rect(tx - 1, y + 9, 3, 1, C.white);
    fb.set(tx, y + 10, C.white);
    fb.set(tx - 2, y + 9, C.ink);
    fb.set(tx + 2, y + 9, C.ink);
    fb.set(tx - 1, y + 10, C.ink);
    fb.set(tx + 1, y + 10, C.ink);
    fb.set(tx, y + 11, C.ink);
  }
}

function drawPeople(fb: Layer, sim: Sim) {
  const step = Math.floor(sim.t * 7);
  const away = Object.values(sim.actors).filter((a) => a.away).sort((p, q) => p.y - q.y);
  for (const a of away) {
    const sprite = walker(LOOKS[a.dept], step, a.moving);
    const ox = Math.round(a.x) - 8;
    const oy = Math.round(a.y) - 30;
    // a little shadow under the feet
    fb.rect(Math.round(a.x) - 5, Math.round(a.y) - 1, 10, 1, C.floorC);
    if (a.dir === 1) fb.blit(sprite, ox, oy);
    else for (let j = 0; j < sprite.h; j++) for (let i = 0; i < sprite.w; i++) {
      const c = sprite.px[j * sprite.w + (sprite.w - 1 - i)];
      if (c) fb.set(ox + i, oy + j, c);
    }
  }
  for (const a of Object.values(sim.actors)) {
    if (a.bubble) {
      if (a.away) bubble(fb, a.bubble.text, Math.round(a.x), Math.round(a.y) - 31, false);
      else bubble(fb, a.bubble.text, cellOrigin(ORDER.indexOf(a.dept))[0] + 16, cellOrigin(ORDER.indexOf(a.dept))[1] - 8, false);
    } else if (a.thinking && !a.away) {
      const [ox, oy] = cellOrigin(ORDER.indexOf(a.dept));
      const dots = ".".repeat(1 + (Math.floor(sim.t * 2) % 3));
      bubble(fb, a.thinking.slice(0, 12) + dots.replace(/\./g, "-"), ox + 16, oy - 8, true);
    }
  }
}

/** Draw one frame onto a 384 x 240 canvas. Scale the canvas with CSS (image-rendering: pixelated). */
export function drawOffice(ctx: CanvasRenderingContext2D, frame: number, opts: OfficeOptions = {}): void {
  const fb = renderFrame(frame, opts);
  if (!IMG.data) IMG.data = ctx.createImageData(W, H);
  const d = IMG.data.data;
  for (let i = 0; i < W * H; i++) {
    const c = RGB[fb.px[i]];
    d[i * 4] = c[0];
    d[i * 4 + 1] = c[1];
    d[i * 4 + 2] = c[2];
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(IMG.data, 0, 0);
}

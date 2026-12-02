/**
 * The Pocket Engineer Studio office, drawn the way Lemo's "16-bit Pixel RPG" style draws: a small native framebuffer of
 * palette indices (320 x 192), one indexed palette, ordered (Bayer) dither for every gradient, sprites with a 1 px ink outline
 * and light from the upper left, then scaled up with nearest-neighbour. Design notes: assets/office-art/TREATMENT.md.
 *
 * Pure drawing code with no imports: the web app (OfficeMap) and Lemo's still renderer (assets/office-art/index.html, bundled
 * from this file) run the same function, so the review frames are what ships.
 */

export const W = 320;
export const H = 192;

export type Dept = "director" | "research" | "script" | "animation" | "editing" | "thumbnail" | "publishing" | "analytics" | "finance";
export const ORDER: readonly Dept[] = ["director", "research", "script", "animation", "editing", "thumbnail", "publishing", "analytics", "finance"];

export const ROOM_W = 100;
export const ROOM_H = 56;
/** top-left of each room in native pixels (3 x 3, with a corridor between) */
export const roomOrigin = (i: number): [number, number] => [5 + (i % 3) * 105, 6 + Math.floor(i / 3) * 62];

const PLATE: Record<Dept, string> = {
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
const HEX = [
  "#000000", // 0
  "#0b1220", // 1 ink
  "#101827", // 2 navy
  "#162033", // 3 navy 2
  "#1d2a40", // 4 navy 3
  "#2a3850", // 5 line
  "#64748b", // 6 slate
  "#94a3b8", // 7 muted
  "#f8fafc", // 8 warm white
  "#ff5a1f", // 9 orange
  "#c2410c", // 10 orange dark
  "#ff9a5c", // 11 orange light
  "#168bff", // 12 blue
  "#0b4f9a", // 13 blue dark
  "#5cb8ff", // 14 blue light
  "#22c55e", // 15 green
  "#15803d", // 16 green dark
  "#fbbf24", // 17 amber
  "#b45309", // 18 amber dark
  "#f2c9a0", // 19 skin
  "#d49a6a", // 20 skin shade
  "#3b2214", // 21 hair dark
  "#8b5a2b", // 22 hair light
  "#8b6b4a", // 23 wood
  "#5c4430", // 24 wood dark
  "#e2e8f0", // 25 paper
  "#7c5cff", // 26 purple
  "#4c34b0", // 27 purple dark
  "#2dd4bf", // 28 teal
  "#f87171", // 29 red
];
const C = { ink: 1, navy: 2, navy2: 3, navy3: 4, line: 5, slate: 6, muted: 7, white: 8, orange: 9, orangeD: 10, orangeL: 11, blue: 12, blueD: 13, blueL: 14, green: 15, greenD: 16, amber: 17, amberD: 18, skin: 19, skinD: 20, hairD: 21, hairL: 22, wood: 23, woodD: 24, paper: 25, purple: 26, purpleD: 27, teal: 28, red: 29 } as const;

const RGB = HEX.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] as const);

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
  /** 1 px frame */
  box(x: number, y: number, w: number, h: number, c: number) {
    this.rect(x, y, w, 1, c);
    this.rect(x, y + h - 1, w, 1, c);
    this.rect(x, y, 1, h, c);
    this.rect(x + w - 1, y, 1, h, c);
  }
  /** fill with two colours blended by an ordered dither; level 0..16 is how much of `b` */
  dither(x: number, y: number, w: number, h: number, a: number, b: number, level: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, BAYER[((y + j) & 3) * 4 + ((x + i) & 3)] < level ? b : a);
  }
  /** a vertical gradient from a to b */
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

// ---------------------------------------------------------------- workers
interface Look {
  shirt: number;
  shirtD: number;
  hair: number;
  style: "short" | "bun" | "long" | "cap" | "spikes";
  extra?: "glasses" | "headset" | "none";
}
const LOOKS: Record<Dept, Look> = {
  director: { shirt: C.orange, shirtD: C.orangeD, hair: C.hairD, style: "short", extra: "glasses" },
  research: { shirt: C.teal, shirtD: C.greenD, hair: C.hairL, style: "bun" },
  script: { shirt: C.purple, shirtD: C.purpleD, hair: C.hairD, style: "long", extra: "glasses" },
  animation: { shirt: C.green, shirtD: C.greenD, hair: C.hairL, style: "spikes" },
  editing: { shirt: C.blue, shirtD: C.blueD, hair: C.hairD, style: "short", extra: "headset" },
  thumbnail: { shirt: C.amber, shirtD: C.amberD, hair: C.hairD, style: "cap" },
  publishing: { shirt: C.red, shirtD: C.orangeD, hair: C.hairL, style: "long", extra: "headset" },
  analytics: { shirt: C.blueL, shirtD: C.blueD, hair: C.hairD, style: "short", extra: "glasses" },
  finance: { shirt: C.amberD, shirtD: C.woodD, hair: C.hairL, style: "short" },
};

/** The seated worker, upper body, 16 x 18, facing the viewer. Arms type in two frames. */
function worker(look: Look, frame: number): Layer {
  const s = new Layer(16, 18);
  // torso and arms (light from the upper left: the right side is the shaded one)
  s.rect(3, 10, 10, 8, look.shirt);
  s.rect(10, 10, 3, 8, look.shirtD);
  s.rect(1, 11, 3, 6, look.shirt);
  s.rect(12, 11, 3, 6, look.shirtD);
  s.rect(6, 10, 4, 1, C.skinD); // neck
  // typing hands
  const up = frame % 2 === 0;
  s.rect(2, up ? 16 : 17, 3, 2, C.skin);
  s.rect(11, up ? 17 : 16, 3, 2, C.skinD);
  // head
  s.rect(4, 2, 8, 8, C.skin);
  s.rect(10, 3, 2, 7, C.skinD);
  s.set(6, 6, C.ink);
  s.set(9, 6, C.ink);
  s.rect(7, 8, 2, 1, C.skinD);
  // hair
  const h = look.hair;
  switch (look.style) {
    case "short":
      s.rect(4, 1, 8, 3, h);
      s.rect(3, 3, 1, 3, h);
      break;
    case "bun":
      s.rect(4, 1, 8, 3, h);
      s.rect(3, 3, 1, 4, h);
      s.rect(6, -0, 4, 1, h);
      s.rect(7, 0, 2, 1, h);
      break;
    case "long":
      s.rect(4, 1, 8, 3, h);
      s.rect(3, 3, 2, 8, h);
      s.rect(11, 3, 2, 8, h);
      break;
    case "spikes":
      s.rect(4, 2, 8, 2, h);
      s.set(5, 1, h);
      s.set(8, 1, h);
      s.set(11, 1, h);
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

// ---------------------------------------------------------------- one room
function room(fb: Layer, dept: Dept, i: number, frame: number, count: number, hover: boolean) {
  const [ox, oy] = roomOrigin(i);
  const L = new Layer(ROOM_W, ROOM_H); // drawn in room coordinates, then placed
  const f = frame & 3;

  // floor: a navy checker, with a single accent dot per 8 px tile
  for (let y = 14; y < ROOM_H; y++) for (let x = 0; x < ROOM_W; x++) L.set(x, y, ((x >> 3) + (y >> 3)) & 1 ? C.navy3 : C.navy2);
  for (let y = 18; y < ROOM_H; y += 8) for (let x = 4; x < ROOM_W; x += 16) L.set(x, y, C.line);
  // back wall with a baseboard and a soft light from the window (dither)
  L.rect(0, 0, ROOM_W, 14, C.navy2);
  L.dither(0, 0, ROOM_W, 14, C.navy2, C.navy3, 6);
  L.rect(0, 13, ROOM_W, 1, C.line);
  L.rect(0, 12, ROOM_W, 1, C.navy3);

  // the window, with drifting clouds
  L.rect(5, 1, 20, 12, C.ink);
  L.gradient(6, 2, 18, 10, C.blue, C.blueL);
  L.rect(14, 2, 1, 10, C.ink);
  L.rect(6, 7, 18, 1, C.ink);
  const cx = 7 + ((f * 4) % 14);
  L.rect(cx, 3, 4, 1, C.white);
  L.rect(cx + 1, 4, 3, 1, C.white);

  // desk, monitor, keyboard, chair
  L.box(47, 19, 14, 16, C.ink);
  L.rect(48, 20, 12, 15, C.slate);
  L.rect(24, 34, 44, 4, C.wood);
  L.rect(24, 34, 44, 1, C.orangeL);
  L.rect(24, 38, 44, 6, C.woodD);
  L.rect(24, 38, 44, 1, C.ink);
  L.rect(40, 40, 12, 3, C.wood);
  L.rect(45, 41, 2, 1, C.amber);
  L.box(27, 22, 15, 12, C.ink);
  L.rect(28, 23, 13, 9, C.blueD);
  for (let r = 0; r < 4; r++) L.rect(30, 24 + r * 2, 4 + ((r * 3 + f) % 5) * 1, 1, r === f ? C.orange : C.blueL);
  L.rect(33, 32, 4, 2, C.ink);
  L.rect(45, 36, 14, 2, C.slate);
  L.rect(46, 36, 12, 1, C.muted);

  // the worker (drawn behind the desk edge so the desk hides the lower body)
  L.blit(worker(LOOKS[dept], f), 46, 19);
  L.rect(24, 34, 44, 4, C.wood);
  L.rect(24, 34, 44, 1, C.orangeL);
  L.rect(45, 36, 14, 2, C.slate);
  L.rect(46, 36, 12, 1, C.muted);
  // the hands rest on the keyboard in front of the desk top
  L.rect(48 + (f % 2) * 6, 35, 2, 1, C.skin);

  // a plant
  L.rect(8, 44, 7, 5, C.orangeD);
  L.rect(8, 44, 7, 1, C.orange);
  L.disc(11, 40, 4, C.greenD);
  L.disc(10, 39, 3, C.green);
  L.set(13, 38, C.greenD);

  props(L, dept, f);

  // name plate (a signpost) and the alert badge
  const label = PLATE[dept];
  const pw = label.length * 4 + 3;
  const px = ((ROOM_W - pw) / 2) | 0;
  L.rect(px, 48, pw, 7, C.ink);
  L.box(px, 48, pw, 7, hover ? C.orange : C.line);
  L.text(label, px + 2, 49, hover ? C.orangeL : C.white);
  if (count > 0) {
    const t = String(Math.min(count, 99));
    const bw = t.length * 4 + 3;
    L.rect(ROOM_W - bw - 3, 47, bw, 8, C.ink);
    L.rect(ROOM_W - bw - 2, 48, bw - 2, 6, C.orange);
    L.text(t, ROOM_W - bw, 49, C.white);
  }

  // room frame, placed on the building
  L.box(0, 0, ROOM_W, ROOM_H, hover ? C.orange : C.ink);
  if (hover) L.box(1, 1, ROOM_W - 2, ROOM_H - 2, C.orangeD);
  fb.blit(L, ox, oy);
}

/** What stands in each room: one unmistakable thing, with a little idle motion. All coordinates are room-local. */
function props(L: Layer, dept: Dept, f: number) {
  switch (dept) {
    case "director": {
      // a cork board with cards; one card flutters
      L.rect(63, 2, 31, 10, C.woodD);
      L.dither(64, 3, 29, 8, C.wood, C.woodD, 5);
      const cards: [number, number, number][] = [[66, 4, C.white], [74, 5, C.orange], [82, 4, C.blueL], [88, 6, C.green], [70, 8, C.amber]];
      cards.forEach(([x, y, c], n) => {
        L.rect(x, y + (n === 1 ? f % 2 : 0), 6, 4, c);
        L.set(x + 2, y + (n === 1 ? f % 2 : 0), C.red);
      });
      // a trophy on the floor
      L.rect(80, 44, 10, 3, C.woodD);
      L.rect(83, 38, 4, 6, C.amber);
      L.rect(80, 28, 10, 8, C.amber);
      L.rect(80, 28, 4, 8, C.orangeL);
      L.rect(87, 28, 3, 8, C.amberD);
      L.rect(78, 30, 2, 4, C.amberD);
      L.rect(90, 30, 2, 4, C.amberD);
      if (f === 1 || f === 3) L.set(82 + f, 27, C.white);
      break;
    }
    case "research": {
      // a bookshelf along the wall and a book stack
      L.rect(62, 1, 33, 12, C.woodD);
      L.rect(63, 2, 31, 4, C.ink);
      L.rect(63, 7, 31, 4, C.ink);
      const cols = [C.orange, C.blue, C.amber, C.green, C.paper, C.purple, C.red];
      for (let n = 0; n < 9; n++) L.rect(64 + n * 3, 3 + (n % 3 === 0 ? 0 : 1), 2, n % 3 === 0 ? 3 : 2, cols[n % cols.length]);
      for (let n = 0; n < 9; n++) L.rect(64 + n * 3, 8 + (n % 2), 2, 3 - (n % 2), cols[(n + 3) % cols.length]);
      L.rect(66 + ((f * 3) % 9) * 3, 7, 2, 1, C.white); // a glowing book
      L.rect(76, 44, 14, 3, C.orange);
      L.rect(77, 41, 12, 3, C.blue);
      L.rect(78, 38, 10, 3, C.paper);
      // a magnifier on the desk
      L.disc(63, 31, 3, C.blueL);
      L.disc(63, 31, 2, C.blueD);
      L.rect(66, 33, 3, 1, C.wood);
      break;
    }
    case "script": {
      // a tall lamp, a paper scroll on the wall, a page that floats up
      L.rect(72, 3, 22, 9, C.paper);
      L.rect(72, 3, 22, 1, C.muted);
      for (let r = 0; r < 4; r++) L.rect(74, 5 + r * 2, 12 + ((r * 5) % 6), 1, C.slate);
      L.rect(79, 24, 2, 24, C.slate);
      L.rect(74, 18, 12, 6, C.amber);
      L.rect(74, 18, 12, 2, C.orangeL);
      L.dither(73, 24, 14, 5, C.navy2, C.amber, 6);
      L.rect(76, 47, 8, 1, C.slate);
      L.rect(58, 30, 8, 4, C.paper);
      L.rect(58, 29, 8, 1, C.white);
      L.rect(59, 24 - (f % 4) * 1, 6, 4, C.white);
      L.rect(60, 25 - (f % 4) * 1, 4, 1, C.slate);
      break;
    }
    case "animation": {
      // a cutaway poster on the wall and a big turning gear
      L.rect(64, 2, 28, 10, C.ink);
      L.rect(65, 3, 26, 8, C.blueD);
      L.rect(68, 5, 8, 4, C.paper);
      L.rect(70, 6, 4, 2, C.orange);
      L.rect(80, 4, 8, 6, C.slate);
      L.rect(82, 6, 4, 2, C.orange);
      const gx = 83;
      const gy = 38;
      L.disc(gx, gy, 9, C.slate);
      for (let t = 0; t < 8; t++) {
        const a = ((t + f / 4) / 8) * Math.PI * 2;
        L.rect(gx + Math.round(Math.cos(a) * 10) - 1, gy + Math.round(Math.sin(a) * 10) - 1, 3, 3, C.slate);
      }
      L.disc(gx, gy, 6, C.muted);
      L.disc(gx, gy, 3, C.orange);
      L.disc(gx, gy, 1, C.navy);
      break;
    }
    case "editing": {
      // a timeline on the wall with a moving playhead, and two speakers
      L.rect(62, 1, 33, 12, C.ink);
      L.rect(63, 2, 31, 10, C.navy3);
      L.rect(64, 3, 14, 2, C.blue);
      L.rect(79, 3, 10, 2, C.orange);
      L.rect(64, 6, 8, 2, C.green);
      L.rect(73, 6, 17, 2, C.blueL);
      L.rect(64, 9, 22, 2, C.amber);
      L.rect(65 + ((f * 7) % 28), 2, 1, 10, C.white);
      for (const sx of [74, 86]) {
        L.rect(sx, 34, 8, 14, C.ink);
        L.disc(sx + 4, 39, f % 2 ? 3 : 2, C.slate);
        L.disc(sx + 4, 44, 1, C.muted);
      }
      break;
    }
    case "thumbnail": {
      // an easel with a framed picture; the frame sparkles
      L.rect(74, 26, 2, 22, C.woodD);
      L.rect(90, 26, 2, 22, C.woodD);
      L.rect(82, 30, 2, 18, C.woodD);
      L.box(72, 22, 22, 16, C.wood);
      L.rect(74, 24, 18, 12, C.blueL);
      L.dither(74, 24, 18, 6, C.blueL, C.blue, 8);
      L.disc(86, 28, 3, C.orange);
      L.rect(74, 32, 18, 4, C.green);
      L.rect(80, 31, 6, 2, C.greenD);
      if (f % 2 === 0) {
        L.set(92 - f, 21, C.white);
        L.set(91 - f, 21, C.amber);
      }
      // a row of small covers on the wall
      for (let n = 0; n < 3; n++) {
        L.box(64 + n * 11, 3, 9, 8, C.ink);
        L.rect(65 + n * 11, 4, 7, 6, [C.orange, C.blue, C.amber][n]);
        L.rect(66 + n * 11, 8, 5, 2, C.white);
      }
      break;
    }
    case "publishing": {
      // a wall calendar, a mailbox and a paper plane crossing the room
      L.rect(66, 1, 24, 12, C.paper);
      L.rect(66, 1, 24, 3, C.orange);
      for (let n = 0; n < 12; n++) L.rect(68 + (n % 6) * 3, 5 + Math.floor(n / 6) * 3, 2, 2, n === 4 ? C.orange : C.slate);
      L.rect(76, 36, 12, 8, C.blue);
      L.rect(76, 36, 12, 2, C.blueL);
      L.rect(80, 44, 4, 6, C.woodD);
      L.rect(88, 32, 1, 6, C.ink);
      L.rect(88, 32 + (f % 2), 4, 2, C.orange);
      const ax = 56 + ((f * 9) % 36);
      L.rect(ax, 20 - (f % 2), 5, 1, C.white);
      L.rect(ax + 1, 21 - (f % 2), 3, 1, C.paper);
      L.set(ax + 4, 19 - (f % 2), C.white);
      break;
    }
    case "analytics": {
      // a wall screen with bars that change, and a line across them
      L.rect(62, 1, 33, 12, C.ink);
      L.rect(63, 2, 31, 10, C.blueD);
      const hs = [4, 6, 3, 7, 5, 8, 6];
      hs.forEach((h, n) => {
        const hh = Math.max(1, Math.min(8, h + (((n + f) % 3) - 1)));
        L.rect(65 + n * 4, 11 - hh, 3, hh, n === 5 ? C.orange : C.blueL);
      });
      for (let x = 0; x < 28; x += 1) L.set(65 + x, 7 - Math.round(Math.sin((x + f * 2) / 4) * 1.5 + x / 10), C.white);
      // a globe on a stand
      L.rect(80, 46, 8, 2, C.slate);
      L.rect(83, 40, 2, 6, C.slate);
      L.disc(84, 34, 6, C.blue);
      L.rect(80, 33, 8, 1, C.blueL);
      L.rect(83 + (f % 2), 29, 2, 10, C.greenD);
      break;
    }
    case "finance": {
      // coin stacks on a shelf, a safe on the floor, a coin that glints
      L.rect(62, 10, 32, 2, C.woodD);
      for (let n = 0; n < 5; n++) {
        const h = 2 + ((n * 2) % 5);
        for (let k = 0; k < h; k++) L.rect(64 + n * 6, 9 - k * 1, 5, 1, k % 2 ? C.amber : C.amberD);
      }
      L.rect(74, 30, 18, 18, C.ink);
      L.rect(75, 31, 16, 16, C.slate);
      L.rect(75, 31, 16, 2, C.muted);
      L.rect(76, 34, 14, 12, C.navy3);
      L.disc(83, 40, 4, C.slate);
      L.disc(83, 40, 2, C.amber);
      L.rect(88, 38, 2, 4, C.amber);
      L.set(64 + (f % 5) * 6, 5, C.white);
      L.rect(58, 31, 4, 3, C.amber);
      L.rect(59, 30, 4, 1, C.amberD);
      break;
    }
  }
}

// ---------------------------------------------------------------- the whole office
export interface OfficeOptions {
  counts?: Partial<Record<Dept, number>>;
  hover?: Dept | null;
}

const IMG: { data: ImageData | null } = { data: null };

/** Build the frame as palette indices. */
export function renderFrame(frame: number, opts: OfficeOptions = {}): Layer {
  const fb = new Layer(W, H);
  // the corridor: a dark checker, so the rooms read as one building
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fb.px[y * W + x] = ((x >> 2) + (y >> 2)) & 1 ? C.ink : C.navy;
  ORDER.forEach((d, i) => room(fb, d, i, frame, opts.counts?.[d] ?? 0, opts.hover === d));
  return fb;
}

/** Draw one frame onto a 320 x 192 canvas. Scale the canvas with CSS (image-rendering: pixelated). */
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

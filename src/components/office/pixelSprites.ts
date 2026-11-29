import type { DeskStationSpec, OfficePropSpec } from "@/shared/officeGrid";
import type {
  DayNightAmbience,
  EmployeeAnimState,
  FacingDir,
  GateDoorActor,
  WorkActionKind,
} from "@/shared/officeState";
import type { Role } from "@/shared/roster";

export interface CharacterPalette {
  skin: string;
  skinShadow: string;
  hair: string;
  hairHighlight: string;
  outfit: string;
  outfitTrim: string;
  accent: string;
  pants: string;
  shoes: string;
  accessory: "glasses" | "headset" | "beret" | "cap" | "visor" | "headphones" | "plumGlasses" | "streak" | "courier";
}

export const ROLE_PALETTES: Record<Role, CharacterPalette> = {
  producer: {
    skin: "#ffd1b3",
    skinShadow: "#e5a887",
    hair: "#3b2214",
    hairHighlight: "#5c3722",
    outfit: "#4a2e1b",
    outfitTrim: "#e1e1f2",
    accent: "#f59e0b",
    pants: "#1e293b",
    shoes: "#0b0d19",
    accessory: "glasses",
  },
  scriptwriter: {
    skin: "#fcd7b6",
    skinShadow: "#e0ab82",
    hair: "#9e472a",
    hairHighlight: "#c25937",
    outfit: "#0e7490",
    outfitTrim: "#164e63",
    accent: "#4edea3",
    pants: "#0f172a",
    shoes: "#064e3b",
    accessory: "headset",
  },
  artDirector: {
    skin: "#fcd4be",
    skinShadow: "#dfa387",
    hair: "#1e293b",
    hairHighlight: "#334155",
    outfit: "#272936",
    outfitTrim: "#a8c686",
    accent: "#f59e0b",
    pants: "#1f2937",
    shoes: "#451a03",
    accessory: "beret",
  },
  illustrator: {
    skin: "#ffd7bd",
    skinShadow: "#e2aa87",
    hair: "#0f172a",
    hairHighlight: "#334155",
    outfit: "#29335c",
    outfitTrim: "#38bdf8",
    accent: "#67e8f9",
    pants: "#11131e",
    shoes: "#0284c7",
    accessory: "cap",
  },
  animator: {
    skin: "#fed7aa",
    skinShadow: "#e0a972",
    hair: "#9333ea",
    hairHighlight: "#c084fc",
    outfit: "#312e81",
    outfitTrim: "#4edea3",
    accent: "#ffc174",
    pants: "#1e1b4b",
    shoes: "#d97706",
    accessory: "visor",
  },
  voiceActor: {
    skin: "#9c5f42",
    skinShadow: "#73422b",
    hair: "#18181b",
    hairHighlight: "#3f3f46",
    outfit: "#27272a",
    outfitTrim: "#94a3b8",
    accent: "#ef4444",
    pants: "#18181b",
    shoes: "#7f1d1d",
    accessory: "headphones",
  },
  editor: {
    skin: "#fde2d0",
    skinShadow: "#e0b097",
    hair: "#581c87",
    hairHighlight: "#7e22ce",
    outfit: "#6d597a",
    outfitTrim: "#d5c3ff",
    accent: "#22d3ee",
    pants: "#1e1b4b",
    shoes: "#3b0764",
    accessory: "plumGlasses",
  },
  socialManager: {
    skin: "#ffe4d6",
    skinShadow: "#dfb39e",
    hair: "#1e293b",
    hairHighlight: "#ec4899",
    outfit: "#2a9d8f",
    outfitTrim: "#ffc174",
    accent: "#f472b6",
    pants: "#1e293b",
    shoes: "#0f766e",
    accessory: "streak",
  },
};

export const COURIER_PALETTE: CharacterPalette = {
  skin: "#ffd1b3",
  skinShadow: "#e5a887",
  hair: "#1e293b",
  hairHighlight: "#059669",
  outfit: "#0f766e",
  outfitTrim: "#f59e0b",
  accent: "#4edea3",
  pants: "#1e293b",
  shoes: "#dc2626",
  accessory: "courier",
};

/** 3x5 crisp bitmap glyphs for uppercase letters, digits, and studio punctuation. */
const FONT_3X5: Record<string, readonly number[]> = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  J: [0b001, 0b001, 0b001, 0b101, 0b010],
  K: [0b101, 0b101, 0b110, 0b101, 0b101],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b101, 0b101, 0b101],
  N: [0b101, 0b111, 0b111, 0b101, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  P: [0b110, 0b101, 0b110, 0b100, 0b100],
  Q: [0b010, 0b101, 0b101, 0b111, 0b011],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b011, 0b100, 0b010, 0b001, 0b110],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b111],
  V: [0b101, 0b101, 0b101, 0b101, 0b010],
  W: [0b101, 0b101, 0b101, 0b111, 0b101],
  X: [0b101, 0b101, 0b010, 0b101, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
  Z: [0b111, 0b001, 0b010, 0b100, 0b111],
  "0": [0b111, 0b101, 0b101, 0b101, 0b111],
  "1": [0b010, 0b110, 0b010, 0b010, 0b111],
  "2": [0b110, 0b001, 0b010, 0b100, 0b111],
  "3": [0b110, 0b001, 0b110, 0b001, 0b110],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
  "5": [0b111, 0b100, 0b110, 0b001, 0b110],
  "6": [0b011, 0b100, 0b111, 0b101, 0b111],
  "7": [0b111, 0b001, 0b010, 0b010, 0b010],
  "8": [0b111, 0b101, 0b111, 0b101, 0b111],
  "9": [0b111, 0b101, 0b111, 0b001, 0b110],
  ":": [0b000, 0b010, 0b000, 0b010, 0b000],
  "!": [0b010, 0b010, 0b010, 0b000, 0b010],
  ".": [0b000, 0b000, 0b000, 0b000, 0b010],
  "-": [0b000, 0b000, 0b111, 0b000, 0b000],
  "%": [0b101, 0b001, 0b010, 0b100, 0b101],
};

export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  const upper = text.toUpperCase();
  ctx.fillStyle = color;
  let cx = Math.round(x);
  const cy = Math.round(y);
  for (let i = 0; i < upper.length; i++) {
    const glyph = FONT_3X5[upper[i]];
    if (glyph) {
      for (let r = 0; r < 5; r++) {
        const rowBits = glyph[r];
        for (let c = 0; c < 3; c++) {
          if ((rowBits >> (2 - c)) & 1) {
            ctx.fillRect(cx + c, cy + r, 1, 1);
          }
        }
      }
    }
    cx += 4;
  }
}

function pxRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
) {
  ctx.fillStyle = fill;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
) {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  ctx.fillStyle = color;
  while (true) {
    ctx.fillRect(ix0, iy0, 1, 1);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

/**
 * Draws a distinct, chunky 24x32 pixel-art employee (or Courier runner) sprite at integer pixel `(x, y)`.
 * Supports all 6 animation states (`idle`, `working`, `walking`, `waiting`, `celebrating`, `error`),
 * cardinal walk facings, and role-specific work motions.
 */
export function drawCharacterSprite(
  ctx: CanvasRenderingContext2D,
  palette: CharacterPalette,
  x: number,
  y: number,
  anim: EmployeeAnimState,
  frame: number,
  workAction: WorkActionKind = "typing",
  facing: FacingDir = "down",
  options: { isCourier?: boolean } = {},
): void {
  const ox = Math.round(x);
  const oy = Math.round(y);

  // Drop shadow on floor
  pxRect(ctx, ox + 5, oy + 28, 14, 3, "rgba(0,0,0,0.5)");

  // Frame-driven integer offsets
  const shakeX = anim === "error" ? (frame === 1 ? -1 : frame === 3 ? 1 : 0) : 0;
  const bounceY =
    anim === "walking"
      ? frame % 2 === 1
        ? -2
        : 0
      : anim === "celebrating"
        ? frame % 2 === 0
          ? -2
          : 0
        : anim === "idle" && frame === 1
          ? 1
          : 0;

  const sx = ox + shakeX;
  const sy = oy + bounceY;

  const isBackView = facing === "up" && (anim === "walking" || anim === "working");
  const eyeShiftX = facing === "left" ? -1 : facing === "right" ? 1 : 0;

  // --- LEGS & SHOES ---
  let leftLegDy = 0;
  let rightLegDy = 0;
  if (anim === "walking") {
    leftLegDy = frame === 0 ? -2 : frame === 2 ? 1 : 0;
    rightLegDy = frame === 2 ? -2 : frame === 0 ? 1 : 0;
  }
  pxRect(ctx, sx + 7, sy + 24 + leftLegDy, 3, 4, palette.pants);
  pxRect(ctx, sx + 14, sy + 24 + rightLegDy, 3, 4, palette.pants);
  pxRect(ctx, sx + 6, sy + 27 + leftLegDy, 4, 3, palette.shoes);
  pxRect(ctx, sx + 13, sy + 27 + rightLegDy, 4, 3, palette.shoes);

  // --- TORSO & UNIFORM ---
  pxRect(ctx, sx + 6, sy + 15, 12, 9, palette.outfit);
  pxRect(ctx, sx + 9, sy + 15, 6, 8, palette.outfitTrim);
  pxRect(ctx, sx + 6, sy + 23, 12, 1, "#0b0d19");

  if (options.isCourier) {
    // Diagonal amber runner sash + leather satchel bag
    pxRect(ctx, sx + 7, sy + 15, 2, 2, palette.accent);
    pxRect(ctx, sx + 9, sy + 17, 2, 2, palette.outfitTrim);
    pxRect(ctx, sx + 11, sy + 19, 2, 2, palette.outfitTrim);
    pxRect(ctx, sx + 13, sy + 21, 2, 2, palette.outfitTrim);
    pxRect(ctx, sx + 4, sy + 18, 3, 6, "#78350f");
    pxRect(ctx, sx + 4, sy + 19, 3, 1, "#b45309");
  } else if (palette.accessory === "glasses") {
    // Producer tie + collar
    pxRect(ctx, sx + 11, sy + 16, 2, 7, palette.accent);
  } else if (palette.accessory === "beret") {
    // Art Director studio apron pocket + brush dab
    pxRect(ctx, sx + 8, sy + 18, 8, 5, palette.accent);
    pxRect(ctx, sx + 9, sy + 19, 6, 1, "#fef08a");
  } else if (palette.accessory === "cap") {
    // Illustrator lapel badge
    pxRect(ctx, sx + 7, sy + 17, 3, 3, palette.accent);
  } else if (palette.accessory === "visor") {
    // Animator neon core stripe
    pxRect(ctx, sx + 11, sy + 16, 2, 7, palette.outfitTrim);
  } else if (palette.accessory === "headphones") {
    // Voice actor silver chest mic clasp
    pxRect(ctx, sx + 9, sy + 17, 6, 3, palette.outfitTrim);
  }

  // --- ARMS (posed per state) ---
  if (anim === "celebrating") {
    const raise = frame % 2 === 0 ? 0 : 1;
    pxRect(ctx, sx + 3, sy + 10 + raise, 3, 5, palette.outfit);
    pxRect(ctx, sx + 3, sy + 9 + raise, 3, 2, palette.skin);
    pxRect(ctx, sx + 18, sy + 10 + raise, 3, 5, palette.outfit);
    pxRect(ctx, sx + 18, sy + 9 + raise, 3, 2, palette.skin);
  } else if (anim === "walking") {
    const swing = frame === 0 ? -2 : frame === 2 ? 2 : 0;
    pxRect(ctx, sx + 3, sy + 15 + swing, 3, 6, palette.outfit);
    pxRect(ctx, sx + 3, sy + 20 + swing, 3, 2, palette.skin);
    pxRect(ctx, sx + 18, sy + 15 - swing, 3, 6, palette.outfit);
    pxRect(ctx, sx + 18, sy + 20 - swing, 3, 2, palette.skin);
  } else if (anim === "waiting") {
    // Holding chunky amber gate review folder forward
    pxRect(ctx, sx + 3, sy + 16, 3, 4, palette.outfit);
    pxRect(ctx, sx + 18, sy + 16, 3, 4, palette.outfit);
    pxRect(ctx, sx + 6, sy + 19, 12, 6, "#f59e0b");
    pxRect(ctx, sx + 7, sy + 20, 10, 4, "#ffddb8");
    pxRect(ctx, sx + 8, sy + 21, 5, 1, "#d97706");
  } else if (anim === "working") {
    const alt = frame % 2 === 0 ? 0 : -2;
    const alt2 = frame % 2 === 1 ? 0 : -2;
    pxRect(ctx, sx + 3, sy + 15 + alt, 3, 5, palette.outfit);
    pxRect(ctx, sx + 3, sy + 13 + alt, 3, 2, palette.skin);
    pxRect(ctx, sx + 18, sy + 15 + alt2, 3, 5, palette.outfit);
    pxRect(ctx, sx + 18, sy + 13 + alt2, 3, 2, palette.skin);

    if (workAction === "whiteboard") {
      pxRect(ctx, sx + 19, sy + 10 + alt2, 3, 4, "#ffc174");
    } else if (workAction === "painting" || workAction === "drawing") {
      const tipX = sx + 17 + (frame % 3);
      pxRect(ctx, tipX, sy + 12, 3, 2, palette.accent);
    } else if (workAction === "launching") {
      pxRect(ctx, sx + 19, sy + 11 + alt2, 4, 3, "#4edea3");
    }
  } else {
    pxRect(ctx, sx + 3, sy + 15, 3, 6, palette.outfit);
    pxRect(ctx, sx + 3, sy + 20, 3, 2, palette.skin);
    pxRect(ctx, sx + 18, sy + 15, 3, 6, palette.outfit);
    pxRect(ctx, sx + 18, sy + 20, 3, 2, palette.skin);
  }

  // --- HEAD & FACE ---
  pxRect(ctx, sx + 6, sy + 5, 12, 10, palette.skin);
  pxRect(ctx, sx + 6, sy + 14, 12, 1, palette.skinShadow);

  // Hair crown + sideburns
  pxRect(ctx, sx + 5, sy + 3, 14, 4, palette.hair);
  pxRect(ctx, sx + 5, sy + 6, 2, 6, palette.hair);
  pxRect(ctx, sx + 17, sy + 6, 2, 6, palette.hair);
  if (isBackView) {
    pxRect(ctx, sx + 6, sy + 5, 12, 9, palette.hair);
    pxRect(ctx, sx + 7, sy + 7, 10, 4, palette.hairHighlight);
  } else {
    pxRect(ctx, sx + 7, sy + 4, 7, 1, palette.hairHighlight);
  }

  // Distinct Role Hats / Headgear / Hair Silhouettes
  if (palette.accessory === "courier") {
    pxRect(ctx, sx + 5, sy + 2, 14, 3, "#059669");
    pxRect(ctx, sx + 6, sy + 1, 12, 2, "#34d399");
    if (!isBackView) pxRect(ctx, sx + 5, sy + 4, 15, 2, "#4edea3");
  } else if (palette.accessory === "beret") {
    pxRect(ctx, sx + 4, sy + 1, 13, 4, "#4edea3");
    pxRect(ctx, sx + 10, sy + 0, 3, 1, "#00a572");
  } else if (palette.accessory === "cap") {
    pxRect(ctx, sx + 6, sy + 2, 12, 3, "#06b6d4");
    pxRect(ctx, sx + 15, sy + 4, 5, 2, "#67e8f9");
  } else if (palette.accessory === "headset") {
    pxRect(ctx, sx + 3, sy + 7, 3, 5, "#2dd4bf");
    pxRect(ctx, sx + 18, sy + 7, 3, 5, "#2dd4bf");
    pxRect(ctx, sx + 5, sy + 2, 14, 2, "#14b8a6");
    if (!isBackView) pxRect(ctx, sx + 5, sy + 11, 4, 2, "#0d9488");
  } else if (palette.accessory === "headphones") {
    pxRect(ctx, sx + 3, sy + 6, 3, 7, "#ef4444");
    pxRect(ctx, sx + 18, sy + 6, 3, 7, "#ef4444");
    pxRect(ctx, sx + 5, sy + 2, 14, 2, "#94a3b8");
  } else if (palette.accessory === "visor") {
    if (isBackView) {
      pxRect(ctx, sx + 5, sy + 4, 14, 10, palette.hair);
    }
    pxRect(ctx, sx + 3, sy + 7, 3, 10, palette.hair);
    pxRect(ctx, sx + 18, sy + 7, 3, 10, palette.hair);
  } else if (palette.accessory === "streak") {
    pxRect(ctx, sx + 4, sy + 6, 2, 9, palette.hair);
    pxRect(ctx, sx + 18, sy + 6, 2, 9, palette.hair);
    pxRect(ctx, sx + 6, sy + 4, 4, 3, "#ec4899");
  } else if (palette.accessory === "plumGlasses") {
    pxRect(ctx, sx + 4, sy + 6, 2, 9, palette.hairHighlight);
    pxRect(ctx, sx + 18, sy + 6, 2, 9, palette.hairHighlight);
  }

  // Eyes & Eyewear (when not facing straight north)
  if (!isBackView) {
    const blink = anim === "idle" && frame === 1;
    const lx = sx + 8 + eyeShiftX;
    const rx = sx + 14 + eyeShiftX;

    if (anim === "celebrating") {
      // Happy arc eyes ^ ^
      pxRect(ctx, lx, sy + 9, 2, 1, "#0b0d19");
      pxRect(ctx, rx, sy + 9, 2, 1, "#0b0d19");
    } else if (palette.accessory === "visor") {
      // Glowing amber cyber visor
      pxRect(ctx, sx + 6, sy + 8, 12, 3, "#f59e0b");
      pxRect(ctx, lx, sy + 9, 3, 1, anim === "working" && frame % 2 === 0 ? "#67e8f9" : "#fffbeb");
      pxRect(ctx, rx - 1, sy + 9, 3, 1, anim === "working" && frame % 2 === 1 ? "#67e8f9" : "#fffbeb");
    } else if (palette.accessory === "glasses" || palette.accessory === "plumGlasses") {
      const frameCol = palette.accessory === "glasses" ? "#ffc174" : "#22d3ee";
      pxRect(ctx, lx - 1, sy + 8, 4, 3, frameCol);
      pxRect(ctx, rx - 1, sy + 8, 4, 3, frameCol);
      pxRect(ctx, sx + 11 + eyeShiftX, sy + 9, 2, 1, frameCol);
      if (!blink) {
        pxRect(ctx, lx, sy + 9, 2, 2, "#0b0d19");
        pxRect(ctx, rx, sy + 9, 2, 2, "#0b0d19");
      }
    } else if (!blink) {
      pxRect(ctx, lx, sy + 8, 2, 3, "#0b0d19");
      pxRect(ctx, rx, sy + 8, 2, 3, "#0b0d19");
      pxRect(ctx, lx, sy + 8, 1, 1, "#e1e1f2");
      pxRect(ctx, rx, sy + 8, 1, 1, "#e1e1f2");
    } else {
      pxRect(ctx, lx, sy + 10, 2, 1, palette.skinShadow);
      pxRect(ctx, rx, sy + 10, 2, 1, palette.skinShadow);
    }

    // Expression mouth
    if (anim === "celebrating") {
      pxRect(ctx, sx + 10 + eyeShiftX, sy + 12, 4, 2, "#dc2626");
    } else if (anim === "error") {
      pxRect(ctx, sx + 10 + eyeShiftX, sy + 12, 4, 2, "#93000a");
    } else {
      pxRect(ctx, sx + 11 + eyeShiftX, sy + 13, 2, 1, "#c27854");
    }
  }

  // --- COURIER CARRIED FOLDER & SPARKLE ---
  if (options.isCourier) {
    const bob = frame % 2 === 0 ? 0 : -1;
    pxRect(ctx, sx + 6, sy + 17 + bob, 12, 7, "#f59e0b");
    pxRect(ctx, sx + 7, sy + 18 + bob, 10, 5, "#ffc174");
    pxRect(ctx, sx + 9, sy + 20 + bob, 5, 1, "#fffbeb");
    if (frame % 2 === 0) {
      pxRect(ctx, sx + 17, sy + 15, 2, 2, "#4edea3");
      pxRect(ctx, sx + 5, sy + 15, 1, 1, "#fffbeb");
    }
  }

  // --- OVERHEAD STATUS FX ---
  if (anim === "waiting") {
    pxRect(ctx, sx + 6, oy - 5, 12, 6, "#0b0d19");
    pxRect(ctx, sx + 7, oy - 4, 10, 4, "#1d1f2b");
    pxRect(ctx, sx + 8, oy - 3, 2, 2, frame === 0 ? "#ffc174" : "#64748b");
    pxRect(ctx, sx + 11, oy - 3, 2, 2, frame === 1 ? "#ffc174" : "#64748b");
    pxRect(ctx, sx + 14, oy - 3, 2, 2, frame === 0 ? "#ffc174" : "#64748b");
  } else if (anim === "working" && workAction === "recording") {
    // Sound-wave bars next to Voice Actor headphones
    const h0 = frame % 2 === 0 ? 5 : 2;
    const h1 = frame % 2 === 1 ? 6 : 3;
    pxRect(ctx, sx + 21, oy + 8 - h0, 1, h0, "#ef4444");
    pxRect(ctx, sx + 22, oy + 8 - h1, 1, h1, "#ffc174");
  } else if (anim === "celebrating") {
    const sp = frame % 2 === 0 ? 0 : 1;
    pxRect(ctx, sx + 2 + sp, sy - 2, 3, 1, "#ffc174");
    pxRect(ctx, sx + 19 - sp, sy - 1, 3, 1, "#4edea3");
    pxRect(ctx, sx + 11, sy - 4, 2, 3, "#ffddb8");
  } else if (anim === "error") {
    const flash = frame % 2 === 0;
    pxRect(ctx, sx + 8, oy - 8, 8, 9, flash ? "#ef4444" : "#93000a");
    pxRect(ctx, sx + 11, oy - 7, 2, 4, "#ffffff");
    pxRect(ctx, sx + 11, oy - 2, 2, 2, "#ffffff");
  }
}

/** Draws the tiled parquet floor deck + aisle runners + North/East walls. */
export function drawOfficeArchitecture(
  ctx: CanvasRenderingContext2D,
  ambience: DayNightAmbience,
  now: Date,
  monitorFrame: number,
  paperPlane: { active: boolean; progress: number },
  reducedMotion: boolean,
): void {
  // Base dark surface
  pxRect(ctx, 0, 0, 304, 272, "#11131e");

  // Parquet tiles across interior (cols 1..17, rows 3..15)
  for (let row = 3; row <= 15; row++) {
    for (let col = 1; col <= 17; col++) {
      const tx = col * 16;
      const ty = row * 16;
      const alt = (row + col) % 2 === 0;
      pxRect(ctx, tx, ty, 16, 16, alt ? "#191b27" : "#151724");
      // Subtle herringbone plank seams
      pxRect(ctx, tx, ty, 16, 1, "#11131e");
      pxRect(ctx, tx + (alt ? 4 : 11), ty, 1, 16, "#121420");
      pxRect(ctx, tx + 2, ty + 8, 12, 1, alt ? "#1d2030" : "#181b29");
    }
  }

  // Subtle floor corridor runner guides leading to Gate 1 (col 5), Gate 3 (col 9) & Gate 2 (col 13)
  pxRect(ctx, 20, 108, 264, 16, "rgba(39, 42, 59, 0.35)");
  pxRect(ctx, 20, 148, 264, 16, "rgba(39, 42, 59, 0.35)");
  pxRect(ctx, 82, 112, 12, 48, "rgba(78, 222, 163, 0.08)");
  pxRect(ctx, 146, 112, 12, 48, "rgba(78, 222, 163, 0.08)");
  pxRect(ctx, 210, 112, 12, 48, "rgba(78, 222, 163, 0.08)");

  // Side & South walls
  pxRect(ctx, 0, 0, 16, 272, "#0b0d19");
  pxRect(ctx, 14, 48, 2, 208, "#272a3b");
  pxRect(ctx, 288, 0, 16, 272, "#0b0d19");
  pxRect(ctx, 288, 48, 2, 208, "#272a3b");
  pxRect(ctx, 0, 256, 304, 16, "#0b0d19");
  pxRect(ctx, 16, 256, 272, 2, "#272a3b");

  // East Launch Window beside Social Manager (col 18, rows 12..13)
  pxRect(ctx, 290, 188, 12, 40, ambience.skyTop);
  pxRect(ctx, 292, 198, 8, 28, ambience.skyBottom);
  pxRect(ctx, 289, 186, 14, 2, "#2dd4bf");
  pxRect(ctx, 289, 228, 14, 2, "#2dd4bf");
  pxRect(ctx, 288, 188, 2, 40, "#4edea3");

  // North back wall (rows 0..2, y 0..48)
  pxRect(ctx, 0, 0, 304, 48, "#151826");
  pxRect(ctx, 0, 44, 304, 4, "#272a3b");
  pxRect(ctx, 0, 47, 304, 1, "#534434");

  // Panoramic Day/Night Skyline Window (x: 24..220, y: 6..38)
  const wx = 24;
  const wy = 6;
  const ww = 196;
  const wh = 32;
  pxRect(ctx, wx - 2, wy - 2, ww + 4, wh + 4, "#272a3b");
  pxRect(ctx, wx, wy, ww, wh / 2, ambience.skyTop);
  pxRect(ctx, wx, wy + wh / 2, ww, wh / 2, ambience.skyBottom);

  if (ambience.showStars) {
    const starCoords = [
      [12, 5], [34, 9], [66, 4], [89, 11], [118, 6], [148, 8], [174, 4], [186, 12],
    ];
    for (let i = 0; i < starCoords.length; i++) {
      const [sx, sy] = starCoords[i];
      const twinkle = !reducedMotion && (monitorFrame + i) % 4 === 0 ? "#ffc174" : "#e1e1f2";
      pxRect(ctx, wx + sx, wy + sy, 1, 1, twinkle);
    }
  }
  if (ambience.showSun) {
    pxRect(ctx, wx + 162, wy + 5, 10, 10, "#ffc174");
    pxRect(ctx, wx + 164, wy + 7, 6, 6, "#fffbeb");
  } else {
    // Pixel crescent moon at night
    pxRect(ctx, wx + 164, wy + 5, 7, 7, "#ffddb8");
    pxRect(ctx, wx + 167, wy + 5, 5, 5, ambience.skyTop);
  }

  // Pixel city skyline silhouettes
  const buildings = [
    [0, 12, 16], [16, 18, 12], [34, 14, 18], [52, 22, 10], [74, 18, 16],
    [92, 10, 20], [108, 20, 12], [128, 16, 16], [146, 22, 10], [164, 14, 18], [182, 14, 14],
  ];
  for (let i = 0; i < buildings.length; i++) {
    const [bx, bw, bh] = buildings[i];
    pxRect(ctx, wx + bx, wy + wh - bh, bw, bh, ambience.horizonColor);
    if (ambience.phase !== "day" && bh >= 14) {
      pxRect(ctx, wx + bx + 3, wy + wh - bh + 3, 2, 2, i % 2 === 0 ? "#ffc174" : "#4edea3");
      pxRect(ctx, wx + bx + 8, wy + wh - bh + 6, 2, 2, "#38bdf8");
    }
  }

  // Window mullions
  for (let mx = wx + 32; mx < wx + ww; mx += 32) {
    pxRect(ctx, mx, wy, 2, wh, "#272a3b");
  }
  pxRect(ctx, wx, wy + Math.floor(wh / 2), ww, 1, "rgba(39,42,59,0.5)");

  // --- REAL-TIME WALL CLOCK (x: 230..286, y: 6..38) ---
  const cx = 230;
  const cy = 6;
  pxRect(ctx, cx, cy, 56, 32, "#0b0d19");
  pxRect(ctx, cx, cy, 56, 1, "#534434");
  pxRect(ctx, cx, cy + 31, 56, 1, "#272a3b");
  pxRect(ctx, cx, cy, 1, 32, "#272a3b");
  pxRect(ctx, cx + 55, cy, 1, 32, "#272a3b");

  // Analog pixel dial on left
  const dialX = cx + 13;
  const dialY = cy + 16;
  pxRect(ctx, cx + 4, cy + 7, 18, 18, "#191b27");
  pxRect(ctx, cx + 5, cy + 6, 16, 1, "#ffc174");
  pxRect(ctx, cx + 5, cy + 25, 16, 1, "#ffc174");
  pxRect(ctx, cx + 3, cy + 8, 1, 16, "#ffc174");
  pxRect(ctx, cx + 22, cy + 8, 1, 16, "#ffc174");
  // Cardinal ticks
  pxRect(ctx, dialX, cy + 8, 1, 2, "#e1e1f2");
  pxRect(ctx, dialX, cy + 22, 1, 2, "#e1e1f2");
  pxRect(ctx, cx + 5, dialY, 2, 1, "#e1e1f2");
  pxRect(ctx, cx + 19, dialY, 2, 1, "#e1e1f2");

  const mins = now.getMinutes();
  const hrs = (now.getHours() % 12) + mins / 60;
  const secs = now.getSeconds();
  const hrAng = (hrs / 12) * Math.PI * 2 - Math.PI / 2;
  const minAng = (mins / 60) * Math.PI * 2 - Math.PI / 2;

  drawPixelLine(ctx, dialX, dialY, dialX + Math.cos(minAng) * 6, dialY + Math.sin(minAng) * 6, "#4edea3");
  drawPixelLine(ctx, dialX, dialY, dialX + Math.cos(hrAng) * 4, dialY + Math.sin(hrAng) * 4, "#ffc174");
  pxRect(ctx, dialX, dialY, 1, 1, secs % 2 === 0 ? "#ffb4ab" : "#ffffff");

  // Digital HH:MM readout on right of clock panel
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(mins).padStart(2, "0");
  const colon = !reducedMotion && secs % 2 === 1 ? " " : ":";
  drawPixelText(ctx, "TIME", cx + 29, cy + 6, "#64748b");
  drawPixelText(ctx, `${hh}${colon}${mm}`, cx + 27, cy + 14, "#4edea3");
  drawPixelText(ctx, ambience.phase, cx + 27, cy + 22, "#ffc174");

  // --- CENTRAL PARTITION WALL (row 8, y: 128..144) ---
  pxRect(ctx, 16, 128, 272, 16, "#151826");
  pxRect(ctx, 16, 128, 272, 2, "#272a3b");
  pxRect(ctx, 16, 142, 272, 2, "#272a3b");
  // Subtle partition stripe
  for (let x = 20; x < 284; x += 12) {
    if ((x >= 64 && x <= 112) || (x >= 128 && x <= 176) || (x >= 192 && x <= 240)) continue;
    pxRect(ctx, x, 134, 6, 4, "#1d2030");
  }

  // Launch Paper Plane Flight (out east window on DONE)
  if (paperPlane.active) {
    const p = paperPlane.progress;
    const px = Math.round(258 + p * 42);
    const py = Math.round(212 - Math.sin(p * Math.PI) * 20);
    pxRect(ctx, px, py, 6, 3, "#4edea3");
    pxRect(ctx, px + 4, py + 1, 3, 1, "#fffbeb");
    pxRect(ctx, px - 4, py + 2, 2, 1, "#ffc174");
  }
}

/** Draws an unlabeled cozy decorative pixel prop (`espresso`, `bonsai`, `cooler`, monsteras). */
export function drawOfficeProp(
  ctx: CanvasRenderingContext2D,
  prop: OfficePropSpec,
  monitorFrame: number,
  reducedMotion: boolean,
): void {
  const x = prop.tile.col * 16;
  const y = prop.tile.row * 16;

  if (prop.id === "espresso") {
    pxRect(ctx, x + 2, y + 4, 12, 11, "#3d2f24");
    pxRect(ctx, x + 4, y + 2, 8, 7, "#64748b");
    pxRect(ctx, x + 5, y + 3, 6, 4, "#94a3b8");
    pxRect(ctx, x + 6, y + 7, 3, 3, "#f59e0b");
    pxRect(ctx, x + 10, y + 4, 1, 1, "#4edea3");
    if (!reducedMotion && monitorFrame % 2 === 0) {
      pxRect(ctx, x + 7, y, 1, 1, "#e1e1f2");
      pxRect(ctx, x + 9, y + 1, 1, 1, "#94a3b8");
    }
  } else if (prop.id === "bonsai" || prop.id === "plantLeft" || prop.id === "plantRight") {
    pxRect(ctx, x + 4, y + 10, 8, 5, "#9a3412");
    pxRect(ctx, x + 3, y + 9, 10, 2, "#b45309");
    pxRect(ctx, x + 7, y + 6, 2, 4, "#78350f");
    pxRect(ctx, x + 3, y + 3, 10, 5, "#065f46");
    pxRect(ctx, x + 4, y + 2, 8, 4, "#4edea3");
    pxRect(ctx, x + 2, y + 5, 4, 3, "#00a572");
    pxRect(ctx, x + 10, y + 5, 4, 3, "#00a572");
  } else if (prop.id === "cooler") {
    pxRect(ctx, x + 4, y + 7, 8, 8, "#cbd5e1");
    pxRect(ctx, x + 5, y + 1, 6, 6, "#0ea5e9");
    pxRect(ctx, x + 6, y + 2, 2, 4, "#bae6fd");
    pxRect(ctx, x + 6, y + 10, 2, 1, "#ef4444");
    pxRect(ctx, x + 9, y + 10, 2, 1, "#38bdf8");
  }
}

/**
 * Draws an empty ergonomic office desk chair at the seat tile when the employee
 * is walking or at a gate, ensuring only ONE character sprite is ever rendered.
 */
export function drawEmptyDeskChair(ctx: CanvasRenderingContext2D, sx: number, sy: number): void {
  // Shadow under chair
  pxRect(ctx, sx + 2, sy + 12, 12, 3, "rgba(0,0,0,0.35)");
  // Wheels / 5-star base
  pxRect(ctx, sx + 3, sy + 11, 10, 2, "#0f172a");
  // Gas cylinder post
  pxRect(ctx, sx + 7, sy + 7, 2, 4, "#64748b");
  // Seat cushion
  pxRect(ctx, sx + 2, sy + 5, 12, 3, "#1e293b");
  pxRect(ctx, sx + 3, sy + 5, 10, 1, "#334155");
  // Backrest
  pxRect(ctx, sx + 3, sy - 4, 10, 9, "#1e293b");
  pxRect(ctx, sx + 4, sy - 3, 8, 7, "#0f172a");
  pxRect(ctx, sx + 5, sy - 2, 6, 5, "#334155");
}

/** Draws a 3x2 tile (48x32) employee desk with Stitch role props, blinking monitors, and status rim. */
export function drawDeskStation(
  ctx: CanvasRenderingContext2D,
  desk: DeskStationSpec,
  status: EmployeeAnimState,
  completed: boolean,
  isSelected: boolean,
  isHovered: boolean,
  progress: number,
  monitorFrame: number,
  reducedMotion: boolean,
  budgetMtdPhp: number = 0,
): void {
  const x = desk.deskRect.col * 16;
  const y = desk.deskRect.row * 16;
  const w = desk.deskRect.w * 16; // 48
  const h = desk.deskRect.h * 16; // 32

  // Rim/border highlight matching status
  const rim =
    status === "error"
      ? "#ef4444"
      : status === "working"
        ? "#f59e0b"
        : status === "waiting"
          ? "#ffc174"
          : isSelected
            ? "#4edea3"
            : isHovered
              ? "#ffc174"
              : completed
                ? "#00a572"
                : "#272a3b";

  // Shadow under desk
  pxRect(ctx, x + 1, y + h - 2, w - 2, 4, "rgba(0,0,0,0.45)");

  // Obsidian + oak workstation block
  pxRect(ctx, x + 1, y + 2, w - 2, h - 4, rim);
  pxRect(ctx, x + 2, y + 3, w - 4, h - 10, "#272936");
  pxRect(ctx, x + 2, y + 20, w - 4, 8, "#191b27");
  pxRect(ctx, x + 3, y + 4, w - 6, 2, "#373846");

  // Desk code plaque & status diode on lower front apron
  drawPixelText(ctx, desk.code, x + 5, y + 22, isSelected ? "#4edea3" : "#94a3b8");
  const diodeOn = status !== "working" || reducedMotion || monitorFrame % 2 === 0;
  const diodeCol =
    status === "error"
      ? "#ffb4ab"
      : status === "working"
        ? diodeOn
          ? "#ffc174"
          : "#855300"
        : status === "waiting"
          ? "#f59e0b"
          : status === "celebrating" || completed
            ? "#4edea3"
            : "#64748b";
  pxRect(ctx, x + w - 8, y + 23, 3, 3, diodeCol);

  // Blink factor for active monitor pixels
  const screenColor =
    status === "error"
      ? "#7f1d1d"
      : status === "working"
        ? monitorFrame % 2 === 0
          ? "#0f766e"
          : "#115e59"
        : "#0b0d19";

  // --- ROLE-SPECIFIC STITCH DESK PROPS ---
  if (desk.role === "producer") {
    // Whiteboard + sticky notes + fresh mug
    pxRect(ctx, x + 6, y + 5, 22, 12, "#cbd5e1");
    pxRect(ctx, x + 7, y + 6, 20, 10, "#e2e8f0");
    pxRect(ctx, x + 9, y + 8, 6, 3, "#f59e0b");
    pxRect(ctx, x + 17, y + 8, 7, 3, "#4edea3");
    pxRect(ctx, x + 9, y + 12, 12, 2, "#29335c");
    pxRect(ctx, x + 35, y + 11, 5, 5, "#b45309");
    pxRect(ctx, x + 36, y + 12, 3, 2, "#fef08a");
  } else if (desk.role === "scriptwriter") {
    // Retro Phosphor CRT + keyboard + blinking cursor
    pxRect(ctx, x + 14, y + 4, 18, 12, "#323441");
    pxRect(ctx, x + 16, y + 6, 14, 8, screenColor);
    pxRect(ctx, x + 17, y + 7, 9, 1, "#4edea3");
    pxRect(ctx, x + 17, y + 9, 11, 1, "#6ffbbe");
    if (!reducedMotion && (monitorFrame % 2 === 0 || status === "working")) {
      pxRect(ctx, x + 17 + (monitorFrame * 2) % 8, y + 11, 3, 1, "#ffc174");
    }
    pxRect(ctx, x + 13, y + 16, 20, 3, "#11131e");
  } else if (desk.role === "artDirector") {
    // Wooden easel + canvas + paint swatch strip
    pxRect(ctx, x + 10, y + 4, 15, 13, "#78350f");
    pxRect(ctx, x + 12, y + 5, 11, 10, "#ffddb8");
    pxRect(ctx, x + 13, y + 7, 4, 4, "#0ea5e9");
    pxRect(ctx, x + 18, y + 9, 4, 4, "#f59e0b");
    pxRect(ctx, x + 30, y + 10, 10, 6, "#11131e");
    pxRect(ctx, x + 31, y + 12, 2, 2, "#e4572e");
    pxRect(ctx, x + 34, y + 12, 2, 2, "#4edea3");
    pxRect(ctx, x + 37, y + 12, 2, 2, "#ffc174");
  } else if (desk.role === "illustrator") {
    // Wide Drawing Tablet + glowing cyan canvas + K0/K1/K2 swatch chips
    pxRect(ctx, x + 8, y + 6, 20, 12, "#0f172a");
    pxRect(ctx, x + 10, y + 8, 16, 8, status === "working" ? "#0891b2" : "#083344");
    pxRect(ctx, x + 11, y + 10, 4, 4, "#ffc174");
    pxRect(ctx, x + 17, y + 9, 6, 5, monitorFrame % 2 === 0 ? "#4edea3" : "#67e8f9");
    pxRect(ctx, x + 25, y + 7, 3, 3, "#f59e0b");

    // Ivo's Desk Calculator with blinking digital readout
    pxRect(ctx, x + 30, y + 6, 8, 12, "#1e293b");
    pxRect(ctx, x + 31, y + 7, 6, 3, "#020617");
    pxRect(ctx, x + 32, y + 8, 4, 1, monitorFrame % 2 === 0 ? "#4edea3" : "#22c55e");
    // Calculator keypad buttons
    pxRect(ctx, x + 31, y + 11, 2, 2, "#64748b");
    pxRect(ctx, x + 34, y + 11, 2, 2, "#f59e0b");
    pxRect(ctx, x + 31, y + 14, 2, 2, "#94a3b8");
    pxRect(ctx, x + 34, y + 14, 2, 2, "#4edea3");

    // Dynamic Golden Coin Stacks that grow with monthly spend (budgetMtdPhp)
    const coinStacks = budgetMtdPhp > 4000 ? 2 : budgetMtdPhp > 0 ? 1 : 0;
    const stackHeight = Math.min(8, Math.max(2, Math.floor(budgetMtdPhp / 600)));

    if (coinStacks >= 1) {
      // Stack 1 (col 1)
      const c1Y = y + 17 - stackHeight;
      pxRect(ctx, x + 40, c1Y, 5, stackHeight, "#d97706");
      for (let s = 0; s < stackHeight; s += 2) {
        pxRect(ctx, x + 40, c1Y + s, 5, 1, "#f59e0b");
      }
      pxRect(ctx, x + 40, c1Y, 5, 1, "#fef08a"); // Top coin rim
    }
    if (coinStacks >= 2) {
      // Stack 2 (beside stack 1, slightly shorter)
      const h2 = Math.max(2, stackHeight - 2);
      const c2Y = y + 17 - h2;
      pxRect(ctx, x + 36, c2Y, 4, h2, "#b45309");
      for (let s = 0; s < h2; s += 2) {
        pxRect(ctx, x + 36, c2Y + s, 4, 1, "#fbbf24");
      }
      pxRect(ctx, x + 36, c2Y, 4, 1, "#fef08a");
    }
    // Occasional coin glint sparkle when budget is growing
    if (coinStacks > 0 && monitorFrame % 3 === 0 && !reducedMotion) {
      pxRect(ctx, x + 43, y + 17 - stackHeight - 1, 1, 1, "#ffffff");
    }
  } else if (desk.role === "animator") {
    // Twin monitors + motion timeline bar + film reel render animation
    pxRect(ctx, x + 6, y + 5, 16, 11, "#1e1b4b");
    pxRect(ctx, x + 8, y + 7, 12, 7, status === "error" ? "#7f1d1d" : screenColor);
    pxRect(ctx, x + 26, y + 5, 16, 11, "#1e1b4b");
    pxRect(ctx, x + 28, y + 7, 12, 7, status === "error" ? "#7f1d1d" : screenColor);
    const playX = !reducedMotion ? (monitorFrame * 3) % 9 : 2;
    pxRect(ctx, x + 9 + playX, y + 9, 3, 3, status === "error" ? "#ef4444" : "#ffc174");
    pxRect(ctx, x + 29, y + 10, 9, 1, "#4edea3");
    pxRect(ctx, x + 29 + playX, y + 8, 1, 5, "#f59e0b");

    if (status === "working" && !reducedMotion) {
      // Rotating film reel hub on left monitor
      const reelHub = monitorFrame % 4;
      const rOffsets = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ];
      const [rx, ry] = rOffsets[reelHub];
      pxRect(ctx, x + 13 + rx, y + 10 + ry, 2, 2, "#4edea3");

      // Dynamic striped render progress bar along bottom of desk
      const barFill = ((monitorFrame * 4) % 20) + 4;
      pxRect(ctx, x + 12, y + 17, 24, 2, "#0f172a");
      pxRect(ctx, x + 12, y + 17, barFill, 2, "#38bdf8");
    } else if (status === "error") {
      drawPixelText(ctx, "ERR", x + 14, y + 17, "#ef4444");
    }
  } else if (desk.role === "voiceActor") {
    // Acoustic padded booth tiles + studio mic + pulsing LUFS meter
    pxRect(ctx, x + 5, y + 4, 38, 6, "#3b1119");
    pxRect(ctx, x + 7, y + 5, 4, 4, "#7f1d1d");
    pxRect(ctx, x + 13, y + 5, 4, 4, "#7f1d1d");
    pxRect(ctx, x + 19, y + 5, 4, 4, "#7f1d1d");
    // Studio boom mic
    pxRect(ctx, x + 18, y + 11, 2, 7, "#94a3b8");
    pxRect(ctx, x + 16, y + 10, 6, 4, "#cbd5e1");
    pxRect(ctx, x + 31, y + 5, 9, 5, status === "working" ? "#dc2626" : "#450a0a");
    drawPixelText(ctx, "AIR", x + 30, y + 13, status === "working" ? "#ffb4ab" : "#64748b");
    if (status === "working" && !reducedMotion) {
      // Dynamic bouncing sound meter / EQ bars next to mic
      const bar1 = ((monitorFrame + 1) % 4) + 2;
      const bar2 = ((monitorFrame + 3) % 5) + 2;
      const bar3 = ((monitorFrame + 2) % 4) + 2;
      pxRect(ctx, x + 8, y + 16 - bar1, 2, bar1, "#4edea3");
      pxRect(ctx, x + 11, y + 16 - bar2, 2, bar2, "#ffc174");
      pxRect(ctx, x + 14, y + 16 - bar3, 2, bar3, "#ef4444");
    }
  } else if (desk.role === "editor") {
    // Dual-monitor Edit Bay + RGB timeline tracks
    pxRect(ctx, x + 6, y + 5, 17, 12, "#0f172a");
    pxRect(ctx, x + 8, y + 7, 13, 8, screenColor);
    pxRect(ctx, x + 25, y + 5, 17, 12, "#0f172a");
    pxRect(ctx, x + 27, y + 7, 13, 8, screenColor);
    pxRect(ctx, x + 9, y + 8, 9, 2, "#38bdf8");
    pxRect(ctx, x + 9, y + 11, 7, 2, "#ef4444");
    pxRect(ctx, x + 9, y + 13, 10, 1, "#ffc174");
    pxRect(ctx, x + 29, y + 9, 8, 4, monitorFrame % 2 === 0 ? "#4edea3" : "#d5c3ff");

    if (status === "working" && !reducedMotion) {
      // Eve's QC clipboard animation while checking
      const qcStep = monitorFrame % 4;
      pxRect(ctx, x + 1, y + 8, 8, 12, "#78350f"); // Wooden clipboard backing
      pxRect(ctx, x + 2, y + 9, 6, 10, "#ffffff"); // Paper sheet
      pxRect(ctx, x + 3, y + 7, 4, 2, "#94a3b8"); // Silver clip
      // Ticking checkmarks
      pxRect(ctx, x + 3, y + 10, 2, 1, "#00a572");
      pxRect(ctx, x + 4, y + 11, 2, 1, "#00a572");
      if (qcStep >= 1) {
        pxRect(ctx, x + 3, y + 13, 2, 1, "#00a572");
        pxRect(ctx, x + 4, y + 14, 2, 1, "#00a572");
      }
      if (qcStep >= 2) {
        pxRect(ctx, x + 3, y + 16, 2, 1, "#00a572");
        pxRect(ctx, x + 4, y + 17, 2, 1, "#00a572");
      }
    }
  } else if (desk.role === "socialManager") {
    // Launch console + big glowing POST button
    pxRect(ctx, x + 6, y + 6, 18, 10, "#101b2a");
    pxRect(ctx, x + 8, y + 8, 14, 6, screenColor);
    pxRect(ctx, x + 9, y + 10, 10, 1, "#2dd4bf");
    // Big tactile POST key
    pxRect(ctx, x + 28, y + 7, 14, 9, completed ? "#4edea3" : "#f59e0b");
    pxRect(ctx, x + 29, y + 8, 12, 6, completed ? "#00a572" : "#ffc174");
    drawPixelText(ctx, "GO", x + 31, y + 9, "#0b0d19");

    if (status === "working" && !reducedMotion) {
      // Sol's phone with notification pops while writing copy
      pxRect(ctx, x + 2, y + 10, 6, 10, "#0f172a"); // Smartphone chassis
      pxRect(ctx, x + 3, y + 11, 4, 8, "#38bdf8"); // Glowing phone screen
      const pop = monitorFrame % 2 === 0;
      const popY = pop ? y + 4 : y + 3;
      pxRect(ctx, x + 5, popY, 6, 5, "#ef4444"); // Red notification badge
      pxRect(ctx, x + 7, popY + 1, 2, 3, "#ffffff"); // Notification exclamation mark
    }
  }

  // Working progress bar on desk front apron
  if (status === "working") {
    const pct = Math.max(10, Math.min(100, progress || 15));
    const fillW = Math.round((pct / 100) * (w - 10));
    pxRect(ctx, x + 5, y + 29, w - 10, 2, "#0b0d19");
    pxRect(ctx, x + 5, y + 29, fillW, 2, "#f59e0b");
  }

  // Selection corner brackets
  if (isSelected) {
    pxRect(ctx, x - 1, y, 4, 1, "#4edea3");
    pxRect(ctx, x - 1, y, 1, 4, "#4edea3");
    pxRect(ctx, x + w - 3, y, 4, 1, "#4edea3");
    pxRect(ctx, x + w, y, 1, 4, "#4edea3");
  }
}

/**
 * Draws Gate 1 / Gate 2 across its 3-tile frame (`48x16`) at `row 8`,
 * animating the sliding steel/amber door leaves smoothly over `frame` (`0 = closed` .. `3 = open`).
 */
export function drawGateDoor(
  ctx: CanvasRenderingContext2D,
  door: GateDoorActor,
  code: "G1" | "G2" | "G3",
  frameColStart: number,
  doorRow: number,
  isHovered: boolean,
  elapsedMs: number,
  reducedMotion: boolean,
): void {
  const x = frameColStart * 16;
  const y = doorRow * 16;

  // Floor threshold visible underneath doorway
  pxRect(ctx, x + 16, y, 16, 16, "#191b27");
  pxRect(ctx, x + 16, y + 7, 16, 2, door.open ? "rgba(78, 222, 163, 0.35)" : "rgba(245, 158, 11, 0.25)");

  // Door pocket on right (col frameColStart + 2) & doorway surround
  pxRect(ctx, x + 33, y + 1, 14, 14, "#0b0d19");

  // Outer door frame header bar
  const frameColor = door.waiting ? "#f59e0b" : isHovered ? "#ffc174" : "#373846";
  pxRect(ctx, x + 14, y, 20, 2, frameColor);
  pxRect(ctx, x + 14, y, 2, 16, frameColor);
  pxRect(ctx, x + 32, y, 2, 16, frameColor);

  // Sliding door leaves (`frame: 0 -> 8px closed each side, 3 -> 1px retracted`)
  const leafWidths = [8, 6, 3, 1];
  const lw = leafWidths[Math.max(0, Math.min(3, door.frame))];
  pxRect(ctx, x + 16, y + 2, lw, 13, door.waiting ? "#d97706" : "#475569");
  pxRect(ctx, x + 32 - lw, y + 2, lw, 13, door.waiting ? "#d97706" : "#475569");
  if (lw >= 3) {
    pxRect(ctx, x + 16 + lw - 1, y + 2, 1, 13, door.waiting ? "#ffc174" : "#94a3b8");
    pxRect(ctx, x + 32 - lw, y + 2, 1, 13, door.waiting ? "#ffc174" : "#94a3b8");
  }

  // Full crisp "GATE 1" / "GATE 2" / "GATE 3" plaque on partition wall
  const gateText = code === "G1" ? "GATE 1" : code === "G2" ? "GATE 2" : "GATE 3";
  const plaqueX = x - 22;
  pxRect(ctx, plaqueX, y + 3, 30, 10, door.waiting ? "#f59e0b" : isHovered ? "#ffc174" : "#272a3b");
  pxRect(ctx, plaqueX + 1, y + 4, 28, 8, "#0b0d19");
  drawPixelText(ctx, gateText, plaqueX + 4, y + 6, door.waiting ? "#ffc174" : "#4edea3");

  // Alert `!` badge on right pillar when waiting for human approval
  if (door.waiting) {
    const bounce = reducedMotion || Math.floor(elapsedMs / 350) % 2 === 0 ? 0 : -1;
    pxRect(ctx, x + 36, y + 3 + bounce, 8, 9, "#ef4444");
    drawPixelText(ctx, "!", x + 39, y + 5 + bounce, "#ffffff");
  } else {
    pxRect(ctx, x + 37, y + 6, 4, 4, door.open ? "#4edea3" : "#f59e0b");
  }
}

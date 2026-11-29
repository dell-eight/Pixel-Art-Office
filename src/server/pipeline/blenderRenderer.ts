import { execFile } from "node:child_process";
import fs from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { env } from "@/server/env";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import type { Script, SystemGraph, SfxCue } from "@/shared/schemas";

const execFileAsync = promisify(execFile);

export const BLENDER_BPY_FEW_SHOT_EXAMPLES = `
### 1. Cutaway Shell (Boolean Bay + Beveled #E2E6EC Rim)
BAD: Unbeveled raw cube with flat black interior and z-fighting Boolean face.
GOOD:
\`\`\`python
bpy.ops.mesh.primitive_cube_add(size=2.0, location=(0, 0, 1.0))
shell = bpy.context.active_object
shell.data.materials.append(mat_cut_rim_e2e6ec)
bev = shell.modifiers.new("Bevel", 'BEVEL'); bev.width = 0.04; bev.segments = 3
bpy.ops.mesh.primitive_cube_add(size=1.8, location=(0, -0.45, 1.0))
cutter = bpy.context.active_object
cutter.display_type = 'WIRE'; cutter.hide_render = True
bool_mod = shell.modifiers.new("Cutaway", 'BOOLEAN'); bool_mod.operation = 'DIFFERENCE'; bool_mod.object = cutter
bpy.ops.object.shade_smooth()
\`\`\`

### 2. Port-to-Port Open Cutaway Pipe (Exact Coordinates, Zero Gaps)
BAD: Guesswork cylinder endpoints floating 0.2m away from chamber ports.
GOOD:
\`\`\`python
curve_data = bpy.data.curves.new("PipeCurve", type='CURVE'); curve_data.dimensions = '3D'
spline = curve_data.splines.new('POLY'); spline.points.add(len(ports) - 1)
for i, (px, py, pz) in enumerate(ports): spline.points[i].co = (px, py, pz, 1.0)
curve_data.bevel_depth = 0.08; curve_data.bevel_resolution = 6
pipe_obj = bpy.data.objects.new("OpenPipe", curve_data)
bpy.context.collection.objects.link(pipe_obj)
pipe_obj.data.materials.append(mat_matte_metal)
\`\`\`

### 3. Spinning Rotor (Local-Axis Linear Rotation Synced to Beat)
BAD: World-axis rotation causing off-center wobble or Bezier ease-in/out stutter on a continuous loop.
GOOD:
\`\`\`python
rotor.rotation_euler = (0.0, 0.0, 0.0); rotor.keyframe_insert("rotation_euler", frame=beat_start)
rotor.rotation_euler = (0.0, math.radians(720), 0.0); rotor.keyframe_insert("rotation_euler", frame=beat_end)
for fc in rotor.animation_data.action.fcurves:
    for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
\`\`\`

### 4. Animated Liquid Flow (Scrolling Glossy Core + Bubbles Along Curve)
BAD: Static opaque blue cylinder with no internal motion.
GOOD:
\`\`\`python
flow_mat = kit.get_or_create_material("PipeFlowWater", total_frames=total_frames) # Principled BSDF glossy cyan + animated UV/mapping
flow_curve.bevel_depth = pipe_radius * 0.72
flow_obj.data.materials.append(flow_mat)
\`\`\`

### 5. Camera Framing (Bezier-Eased Push-In -> Pullback, 9:16 Safe Margins)
BAD: Hard linear camera snaps or hero part cropped behind lower-third captions.
GOOD:
\`\`\`python
cam.location = (cx, -7.5, cz + 1.4); cam.keyframe_insert("location", frame=beat_start) # 8°-12° elevated front-iso
cam.location = (tx, -4.2, tz + 0.75); cam.keyframe_insert("location", frame=beat_start + 22) # smooth Bezier push-in
kit.set_keyframe_interpolation(cam.animation_data.action, 'BEZIER')
\`\`\`
`.trim();

export const BLENDER_BPY_SYSTEM_PROMPT = `You are the Blender (bpy) 3D Code Generator for **Pocket Engineer** ("Everyday machines, sliced open in 30 seconds").
Generate clean, deterministic headless Blender Python (bpy) scripts that render 9:16 vertical (1080x1920 @ 30fps) stylized matte-clay cutaway explainers.

VISUAL & GEOMETRY STANDARDS:
1. STYLE: Bright, playful flat-shaded / matte-clay 3D cutaway; 8°–12° elevated front-isometric camera; crisp #E2E6EC beveled cutaway wall rims; deep #232B36 recessed interior chambers; 3-point soft studio daylight with soft contact shadows (zero dark/muddy scenes).
2. CLEAN MESHES: Always apply Bevel modifiers + shade_smooth / auto-smooth normals, clean Boolean cutaway bays (hide cutter from render), and Principled BSDF presets (matte clay, brushed metal, glossy translucent liquid).
3. PORT-TO-PORT PRECISION: Connect every pipe, shaft, and chamber using exact inlet/outlet coordinates—zero floating parts, zero clipping, zero sky-dropping object spawns (use in-place scale-in reveals synced to beat startFrame).
4. ANIMATION & CAMERA: Local-axis linear rotation for rotors/gears, animated liquid flow along curve paths, heat glow/steam where applicable, and Bezier-eased camera choreography (wide establishing -> tight push-ins -> smooth pullback, keeping hero parts clear of the lower 20% caption zone).

FEW-SHOT EXAMPLES (GOOD vs BAD):
${BLENDER_BPY_FEW_SHOT_EXAMPLES}`;

export interface BlenderInfo {
  available: boolean;
  executablePath: string;
  version: string;
  engine: string; // e.g. "BLENDER_EEVEE"
  majorVersion: number;
  minorVersion: number;
}

export interface BlenderPartSpec {
  id: string;
  name: string;
  kind: "house" | "tower" | "pump" | "valve" | "hydrant" | string;
  x: number;
  y: number;
  z: number;
  startFrame: number;
  sfxTag?: string;
  focusTarget?: [number, number, number];
}

export interface BlenderPipeSpec {
  id: string;
  name: string;
  points: [number, number, number][];
  radius: number;
  startFrame: number;
  endFrame: number;
  hasFlow: boolean;
  flowStartFrame?: number;
}

export interface BlenderBeatCameraSpec {
  beatIndex: number;
  startFrame: number;
  endFrame: number;
  focusPos?: [number, number, number];
}

export interface BlenderSceneSpec {
  totalFrames: number;
  fps: number;
  engine?: string;
  parts: BlenderPartSpec[];
  pipes: BlenderPipeSpec[];
  beats: BlenderBeatCameraSpec[];
  sfxCues: SfxCue[];
}

export interface DominoChainValidationResult {
  valid: boolean;
  issues: string[];
}

/**
 * Validates that a script strictly follows the "One More Part" domino-chain formula
 * and enforces a 1:1 lock between beat narration and modeled 3D physical parts.
 */
export function validateDominoChainScript(
  script: Script,
  options: { isTestMode?: boolean; renderer?: string } = {},
): DominoChainValidationResult {
  const issues: string[] = [];
  const beats = script.beats;

  if (!beats || beats.length < 3) {
    issues.push(`Script must have at least 3 beats, got ${beats?.length ?? 0}`);
    return { valid: false, issues };
  }

  const isCartoony25d = options.renderer === "cartoony-25d-cutaway" || options.renderer === "blender-cartoony-cutaway";
  const titleAndHook = `${script.title || ""} ${script.hook || ""}`.toLowerCase();
  const isHydroDam = /\b(hydro|hydroelectric|dam|penstock|water turbine|hydro turbine)\b/i.test(titleAndHook);

  // 1. Hook / Beat 1 Everyday Failure & First Part Check
  const beat1 = beats[0];
  const b1Text = `${beat1.narration} ${script.hook || ""}`.toLowerCase();
  
  if (isCartoony25d) {
    // Generic topic validation: ensure hook exists and Beat 1 introduces the first physical part
    if (b1Text.trim().length < 10) {
      issues.push("Beat 1 must start with an engaging, relatable hook.");
    }
    if (!beat1.so_you_add || beat1.so_you_add.trim().length < 2) {
      issues.push("Beat 1 must name the initial source / containment part.");
    }
  } else if (isHydroDam) {
    const hydroHookRegex = /(river|water|energy|sea|rush|flow|power|waste|stop|block|current|fall)/i;
    if (!hydroHookRegex.test(b1Text)) {
      issues.push("Beat 1 must start with an instant, relatable hook (e.g. rushing river wasting massive energy).");
    }
    const hydroB1PartRegex = /(dam|reservoir|river|concrete|wall)/i;
    if (!hydroB1PartRegex.test(b1Text) && !hydroB1PartRegex.test(beat1.so_you_add.toLowerCase())) {
      issues.push("Beat 1 must name the concrete dam or reservoir part.");
    }
  } else {
    const relatableFailureRegex = /(shower|trickle|tap|morning|pressure|drop|weak|crash|fail|empty|dry|sink|run out|water|7 am|turn on)/i;
    if (!relatableFailureRegex.test(b1Text)) {
      issues.push("Beat 1 must start with an instant, relatable everyday failure (e.g. morning shower pressure drop / weak trickle).");
    }
    const b1PartRegex = /(pump|well|groundwater|aquifer)/i;
    if (!b1PartRegex.test(b1Text) && !b1PartRegex.test(beat1.so_you_add.toLowerCase())) {
      issues.push("Beat 1 must name the groundwater well pump or aquifer part.");
    }
  }

  // 2. Forbidden unmodeled hallucinations (only for Blender Kenney asset mode)
  const forbiddenHallucinations = isCartoony25d
    ? []
    : [
        "pipe insulation",
        "water meter",
        "water softener",
        "filtration resin",
        "water heater",
        "hot water boiler",
        "boiler",
        "septic tank",
        "chlorination tank",
      ];

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const nLower = b.narration.toLowerCase();
    const addLower = b.so_you_add.toLowerCase();

    // Check required schema fields
    if (!b.problem || b.problem.trim().length < 3) {
      issues.push(`Beat ${i + 1} must have a defined 'problem' field.`);
    }
    if (!b.so_you_add || b.so_you_add.trim().length < 3) {
      issues.push(`Beat ${i + 1} must have a defined 'so_you_add' field naming the active 3D part.`);
    }

    // Check forbidden unmodeled hallucinations
    for (const forbidden of forbiddenHallucinations) {
      if (nLower.includes(forbidden)) {
        issues.push(`Beat ${i + 1} hallucinates unmodeled concept '${forbidden}' not present in the 3D scene.`);
      }
    }

    if (isHydroDam) {
      // 1:1 physical lock for hydro dam topics
      if (beats.length <= 5) {
        // 4-beat test sequence: Dam -> Penstock -> Turbine -> Generator/House
        if (i === 0) {
          if (!/(dam|reservoir|river|concrete|wall)/i.test(nLower)) {
            issues.push(`Beat 1 narration must name the concrete dam wall or reservoir.`);
          }
        } else if (i === 1) {
          if (!/(penstock|tunnel|pressure tunnel|conduit|steep|pipe)/i.test(nLower)) {
            issues.push(`Beat 2 narration must name the penstock pressure tunnel.`);
          }
        } else if (i === 2) {
          if (!/(turbine|runner|wheel|blades|impeller)/i.test(nLower)) {
            issues.push(`Beat 3 narration must name the hydro turbine runner.`);
          }
        } else if (i >= 3) {
          if (!/(generator|copper|coil|power|transmission|pylon|wire|house|home|lights)/i.test(nLower)) {
            issues.push(`Final beat narration must pay off with the generator, transmission line, or energized home.`);
          }
        }
      } else {
        // 8-beat production sequence
        if (i === 0) {
          if (!/(dam|reservoir|river|concrete|wall)/i.test(nLower)) {
            issues.push(`Beat 1 narration must name the concrete dam wall or reservoir.`);
          }
        } else if (i === 1) {
          if (!/(trash rack|rack|grate|intake|debris|log|gate)/i.test(nLower)) {
            issues.push(`Beat 2 narration must name the trash rack or intake gate.`);
          }
        } else if (i === 2) {
          if (!/(penstock|tunnel|pressure tunnel|conduit|steep)/i.test(nLower)) {
            issues.push(`Beat 3 narration must name the penstock pressure tunnel.`);
          }
        } else if (i === 3) {
          if (!/(turbine|runner|wheel|blades|impeller)/i.test(nLower)) {
            issues.push(`Beat 4 narration must name the hydro turbine runner.`);
          }
        } else if (i === 4) {
          if (!/(draft tube|tailrace|discharge|exit|chute|spent)/i.test(nLower)) {
            issues.push(`Beat 5 narration must name the draft tube or tailrace.`);
          }
        } else if (i === 5) {
          if (!/(generator|rotor|stator|copper|coil|magnet)/i.test(nLower)) {
            issues.push(`Beat 6 narration must name the generator or copper coils.`);
          }
        } else if (i === 6) {
          if (!/(transformer|pylon|tower|transmission|cables|lines|voltage|grid)/i.test(nLower)) {
            issues.push(`Beat 7 narration must name the step-up transformer or transmission pylon.`);
          }
        } else if (i >= 7) {
          if (!/(spillway|overflow|house|home|lights|tap|clean power)/i.test(nLower)) {
            issues.push(`Final beat narration must pay off with the overflow spillway or energized home.`);
          }
        }
      }
    } else {
      // 1:1 physical lock for water-tower topics
      const b1PartRegex = /(pump|well|groundwater|aquifer)/i;
      if (i === 0) {
        if (!b1PartRegex.test(nLower)) {
          issues.push(`Beat 1 narration must name the well pump / aquifer part.`);
        }
      } else if (i === 1) {
        const towerRegex = /(tower|tank)/i;
        if (!towerRegex.test(nLower)) {
          issues.push(`Beat 2 narration must name the water tower / elevated tank.`);
        }
      } else if (i === 2 || (i === beats.length - 2 && beats.length > 3)) {
        const distRegex = /(hydrant|valve|main|collar|t-junction|junction|distribution)/i;
        if (!distRegex.test(nLower)) {
          issues.push(`Beat 3 narration must name the gate valve, distribution main, or fire hydrant.`);
        }
      } else if (i === beats.length - 1) {
        const houseRegex = /(tap|faucet|sink|house|kitchen)/i;
        if (!houseRegex.test(nLower)) {
          issues.push(`Final beat narration must pay off with the kitchen faucet, sink, or cutaway house.`);
        }
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

/**
 * Step 0: Detects blender.exe on the machine:
 * Checks BLENDER_PATH env var, PATH, and standard Windows/macOS/Linux locations.
 * Inspects `blender --version` and determines the appropriate EEVEE engine identifier.
 */
let cachedBlenderInfo: BlenderInfo | null = null;

export async function detectBlender(customPath?: string): Promise<BlenderInfo> {
  if (cachedBlenderInfo && !customPath) {
    return cachedBlenderInfo;
  }

  const candidates: string[] = [];
  const custom = customPath || env().BLENDER_PATH || process.env.BLENDER_PATH;
  if (custom) candidates.push(custom);

  // Common Windows installation paths (Blender 3.x, 4.x, 5.x)
  if (process.platform === "win32") {
    const pf = process.env["ProgramFiles"] || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const localApp = process.env["LOCALAPPDATA"] || "C:\\Users\\User\\AppData\\Local";

    const searchDirs = [
      path.join(pf, "Blender Foundation"),
      path.join(pf86, "Blender Foundation"),
      path.join(localApp, "Programs", "Blender Foundation"),
    ];

    for (const sDir of searchDirs) {
      if (fs.existsSync(sDir)) {
        try {
          const entries = fs.readdirSync(sDir);
          for (const entry of entries) {
            const exe = path.join(sDir, entry, "blender.exe");
            if (fs.existsSync(exe)) candidates.push(exe);
          }
        } catch {}
      }
    }
    // Also check PATH for `blender`
    candidates.push("blender.exe");
    candidates.push("blender");
  } else {
    candidates.push(
      "/Applications/Blender.app/Contents/MacOS/Blender",
      "/usr/bin/blender",
      "/usr/local/bin/blender",
      "blender",
    );
  }

  for (const cand of candidates) {
    try {
      const { stdout } = await execFileAsync(cand, ["--version"], { timeout: 8000 });
      const versionMatch = stdout.match(/Blender\s+(\d+)\.(\d+)\.?(\d+)?/i);
      if (versionMatch) {
        const major = parseInt(versionMatch[1], 10);
        const minor = parseInt(versionMatch[2], 10);
        const versionStr = `${major}.${minor}.${versionMatch[3] || "0"}`;

        // Auto-select the right EEVEE render engine identifier
        // Blender 5.x and 4.2+ use BLENDER_EEVEE natively
        const engine = "BLENDER_EEVEE";

        const info: BlenderInfo = {
          available: true,
          executablePath: cand,
          version: versionStr,
          engine,
          majorVersion: major,
          minorVersion: minor,
        };
        if (!customPath) cachedBlenderInfo = info;
        return info;
      }
    } catch {
      // Continue to next candidate
    }
  }

  const fallback: BlenderInfo = {
    available: false,
    executablePath: "",
    version: "0.0.0",
    engine: "BLENDER_EEVEE",
    majorVersion: 0,
    minorVersion: 0,
  };
  if (!customPath) cachedBlenderInfo = fallback;
  return fallback;
}

/**
 * Plans a 3D scene from the script beats and system graph:
 * Assigns start frames, connects 3D pipe curves, and targets camera focus positions.
 */
export function planBlenderSceneFromSystem(params: {
  script: Script;
  system?: SystemGraph;
  voiceTakes?: { beat: number; durationSec: number }[];
  targetSeconds?: number;
  fps?: number;
}): BlenderSceneSpec {
  const { script, system, voiceTakes } = params;
  const fps = params.fps ?? 30;

  // Calculate beat timing in frames
  const beatDurations: number[] = script.beats.map((b) => {
    const take = voiceTakes?.find((v) => v.beat === b.index);
    return take ? Math.max(3.0, take.durationSec) : Math.max(3.0, b.seconds);
  });

  const beatFrames: { beatIndex: number; startFrame: number; endFrame: number }[] = [];
  let currentFrame = 1;
  for (let i = 0; i < beatDurations.length; i++) {
    const frames = Math.round(beatDurations[i] * fps);
    beatFrames.push({
      beatIndex: script.beats[i].index,
      startFrame: currentFrame,
      endFrame: currentFrame + frames - 1,
    });
    currentFrame += frames;
  }
  const totalFrames = currentFrame - 1;

  // Known 3D diorama anchors
  const coords: Record<string, [number, number, number]> = {
    source: [-3.8, -0.3, -3.8],
    aquifer: [-3.8, -0.3, -3.8],
    well: [-3.8, -0.3, -2.4],
    pump: [-2.2, -0.3, 0.0],
    tower: [-0.5, -0.3, 0.0],
    tank: [-0.5, -0.3, 3.6],
    valve: [1.5, -0.3, -1.2],
    main: [1.5, -0.3, -1.2],
    hydrant: [2.2, -0.3, 0.0],
    house: [3.8, -0.3, 0.0],
    sink: [3.3, -0.3, 0.88],
    tap: [3.3, -0.3, 0.88],
  };

  const titleAndHook = `${script.title || ""} ${script.hook || ""}`.toLowerCase();
  const isHydroDam = /\b(hydro|hydroelectric|dam|penstock|water turbine|hydro turbine)\b/i.test(titleAndHook);

  const parts: BlenderPartSpec[] = [];
  const sfxCues: SfxCue[] = [];
  const pipes: BlenderPipeSpec[] = [];

  // Determine beat index for each known component based on script beats
  const beatCount = script.beats.length;

  if (isHydroDam) {
    if (beatCount <= 5) {
      // 4 Domino-Chain Beats for Fast Hydroelectric Dam Iterations
      for (let i = 0; i < beatCount; i++) {
        const bf = beatFrames[i];
        if (i === 0) {
          // Beat 1: Curved Concrete Dam Wall & Rising Upstream Reservoir
          parts.push({
            id: "dam",
            name: "Curved Concrete Dam Wall & Reservoir",
            kind: "hydro_dam",
            x: -1.5,
            y: 0.0,
            z: 0.0,
            startFrame: bf.startFrame,
            sfxTag: "heavy-drop",
            focusTarget: [-1.15, 0.35, 1.70],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.90 });
        } else if (i === 1) {
          // Beat 2: Cutaway Sloping Penstock Pressure Tunnel
          parts.push({
            id: "penstock",
            name: "Cutaway Penstock Tunnel",
            kind: "penstock",
            x: -0.5,
            y: 0.0,
            z: 1.2,
            startFrame: bf.startFrame,
            sfxTag: "pipe-whoosh",
            focusTarget: [-0.35, 0.40, 0.90],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "pipe-whoosh", volume: 0.85 });
        } else if (i === 2) {
          // Beat 3: Open Cutaway Turbine Chamber & High-Speed Runner Wheel
          parts.push({
            id: "turbine",
            name: "Spinning Hydro Turbine Runner Wheel",
            kind: "turbine",
            x: 0.8,
            y: 0.0,
            z: 0.3,
            startFrame: bf.startFrame,
            sfxTag: "build-clunk",
            focusTarget: [0.80, 0.45, 0.40],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "build-clunk", volume: 0.90 });
        } else if (i >= 3) {
          // Beat 4: Copper Generator, Transmission Pylon & Energized Suburban House
          parts.push({
            id: "generator_house",
            name: "Copper Generator, Transmission Pylon & Lit House",
            kind: "generator_house",
            x: 0.8,
            y: 0.0,
            z: 0.0,
            startFrame: bf.startFrame,
            sfxTag: "heavy-drop",
            focusTarget: [2.35, 0.45, 1.20],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.90 });
        }
      }

      // Hydro Dam Water Flow Streams & Transmission Cables for 4-Beat Mode
      const penstockStart = beatFrames[1]?.startFrame ?? 1;
      pipes.push({
        id: "penstock_pipe",
        name: "Cutaway Penstock Water Stream",
        points: [
          [-1.2, 0.0, 1.5],
          [-0.5, 0.0, 0.92],
          [0.2, 0.0, 0.35],
        ],
        radius: 0.14,
        startFrame: penstockStart,
        endFrame: penstockStart + 22,
        hasFlow: true,
        flowStartFrame: penstockStart + 24,
      });

      const tailraceStart = beatFrames[2]?.startFrame ?? 1;
      pipes.push({
        id: "tailrace_pipe",
        name: "Lower River Tailrace Stream",
        points: [
          [0.8, 0.0, -0.32],
          [1.8, 0.0, -0.32],
          [3.0, 0.0, -0.32],
          [4.8, 0.0, -0.32],
        ],
        radius: 0.16,
        startFrame: tailraceStart,
        endFrame: tailraceStart + 22,
        hasFlow: true,
        flowStartFrame: tailraceStart + 24,
      });

      const powerStart = beatFrames[3]?.startFrame ?? 1;
      pipes.push({
        id: "power_cables",
        name: "High Voltage Transmission Lines",
        points: [
          [0.8, 0.0, 1.6],
          [2.0, 0.0, 1.8],
          [2.6, 0.0, 2.5],
          [3.8, 0.0, 1.5],
        ],
        radius: 0.02,
        startFrame: powerStart,
        endFrame: powerStart + 20,
        hasFlow: false,
      });
    } else {
      // 8 Domino-Chain Beats for Hydroelectric Dam Cutaway Production
      for (let i = 0; i < beatCount; i++) {
        const bf = beatFrames[i];
        if (i === 0) {
          // Beat 1: Curved Concrete Dam Wall & Rising Upstream Reservoir
          parts.push({
            id: "dam",
            name: "Curved Concrete Dam Wall & Reservoir",
            kind: "hydro_dam",
            x: -1.5,
            y: 0.0,
            z: 0.0,
            startFrame: bf.startFrame,
            sfxTag: "heavy-drop",
            focusTarget: [-2.2, 0.0, 1.4],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.65 });
        } else if (i === 1) {
          // Beat 2: Heavy Steel Trash Rack & Intake Gate
          parts.push({
            id: "trash_rack",
            name: "Steel Trash Rack & Intake Gate",
            kind: "trash_rack",
            x: -1.75,
            y: 0.0,
            z: 2.2,
            startFrame: bf.startFrame,
            sfxTag: "build-clunk",
            focusTarget: [-1.6, 0.0, 2.8],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "build-clunk", volume: 0.65 });
        } else if (i === 2) {
          // Beat 3: Cutaway Sloping Penstock Pressure Tunnel
          parts.push({
            id: "penstock",
            name: "Cutaway Penstock Tunnel",
            kind: "penstock",
            x: -0.5,
            y: 0.0,
            z: 1.2,
            startFrame: bf.startFrame,
            sfxTag: "pipe-whoosh",
            focusTarget: [-0.5, 0.0, 1.2],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "pipe-whoosh", volume: 0.60 });
        } else if (i === 3) {
          // Beat 4: Powerhouse Chamber & Spinning Hydro Turbine Runner
          parts.push({
            id: "turbine",
            name: "Spinning Hydro Turbine Runner Wheel",
            kind: "turbine",
            x: 0.8,
            y: 0.0,
            z: 0.3,
            startFrame: bf.startFrame,
            sfxTag: "build-clunk",
            focusTarget: [0.8, 0.0, 0.4],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "build-clunk", volume: 0.65 });
        } else if (i === 4) {
          // Beat 5: Flared Draft Tube & Lower Tailrace Chute
          parts.push({
            id: "draft_tube",
            name: "Flared Draft Tube & Lower Tailrace",
            kind: "draft_tube",
            x: 1.5,
            y: 0.0,
            z: -0.1,
            startFrame: bf.startFrame,
            sfxTag: "pipe-whoosh",
            focusTarget: [1.5, 0.0, -0.1],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "pipe-whoosh", volume: 0.60 });
        } else if (i === 5) {
          // Beat 6: Stator & Spinning Copper-Coil Rotor Generator
          parts.push({
            id: "generator",
            name: "Stator & Spinning Copper-Coil Generator",
            kind: "generator",
            x: 0.8,
            y: 0.0,
            z: 1.1,
            startFrame: bf.startFrame,
            sfxTag: "build-clunk",
            focusTarget: [0.8, 0.0, 1.2],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "build-clunk", volume: 0.65 });
        } else if (i === 6) {
          // Beat 7: Step-Up Transformer & High-Voltage Transmission Pylon
          parts.push({
            id: "transformer",
            name: "Step-Up Transformer & Transmission Pylon",
            kind: "transformer",
            x: 2.4,
            y: 0.0,
            z: 0.0,
            startFrame: bf.startFrame,
            sfxTag: "heavy-drop",
            focusTarget: [2.8, 0.0, 1.4],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.65 });
        } else if (i >= 7) {
          // Beat 8: Overflow Spillway Chute & Energized Suburban House
          parts.push({
            id: "spillway_house",
            name: "Overflow Spillway & Energized Suburban House",
            kind: "spillway_house",
            x: 4.2,
            y: 0.0,
            z: 0.0,
            startFrame: bf.startFrame,
            sfxTag: "heavy-drop",
            focusTarget: [4.2, 0.0, 1.0],
          });
          sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.65 });
        }
      }

      // Hydro Dam Water Flow Streams & Transmission Cables
      const penstockStart = beatFrames[2]?.startFrame ?? 1;
      pipes.push({
        id: "penstock_pipe",
        name: "Cutaway Penstock Water Stream",
        points: [
          [-1.5, 0.0, 2.2],
          [-0.5, 0.0, 1.3],
          [0.5, 0.0, 0.3],
        ],
        radius: 0.14,
        startFrame: penstockStart,
        endFrame: penstockStart + 22,
        hasFlow: true,
        flowStartFrame: penstockStart + 24,
      });

      const tailraceStart = beatFrames[4]?.startFrame ?? 1;
      pipes.push({
        id: "tailrace_pipe",
        name: "Lower River Tailrace Stream",
        points: [
          [0.8, 0.0, 0.0],
          [1.5, 0.0, -0.2],
          [2.5, 0.0, -0.3],
          [4.5, 0.0, -0.3],
        ],
        radius: 0.18,
        startFrame: tailraceStart,
        endFrame: tailraceStart + 22,
        hasFlow: true,
        flowStartFrame: tailraceStart + 24,
      });

      const powerStart = beatFrames[6]?.startFrame ?? 1;
      pipes.push({
        id: "power_cables",
        name: "High Voltage Transmission Lines",
        points: [
          [0.8, 0.0, 1.6],
          [2.2, 0.0, 0.6],
          [2.2, 0.0, 2.2],
          [3.0, 0.0, 2.8],
          [4.2, 0.0, 1.6],
        ],
        radius: 0.02,
        startFrame: powerStart,
        endFrame: powerStart + 20,
        hasFlow: false,
      });
    }
  } else {
    // Water Tower Explainer (4-5 Beats)
    for (let i = 0; i < beatCount; i++) {
      const bf = beatFrames[i];
      if (i === 0) {
        parts.push({
          id: "pump",
          name: "Booster Pump Station",
          kind: "pump",
          x: -2.2,
          y: 0.0,
          z: 0.0,
          startFrame: bf.startFrame,
          sfxTag: "build-clunk",
          focusTarget: [-2.9, 0.0, -1.6],
        });
        sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "build-clunk", volume: 0.65 });
      } else if (i === 1) {
        parts.push({
          id: "tower",
          name: "Elevated Water Tower",
          kind: "tower",
          x: -0.5,
          y: 0.0,
          z: 0.0,
          startFrame: bf.startFrame,
          sfxTag: "heavy-drop",
          focusTarget: [-0.5, 0.0, 3.2],
        });
        sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.65 });
      } else if (i === 2 || (i === beatCount - 2 && beatCount > 3)) {
        parts.push({
          id: "valve",
          name: "Distribution Gate Valve",
          kind: "valve",
          x: 1.5,
          y: 0.0,
          z: -1.2,
          startFrame: bf.startFrame,
          sfxTag: "build-clunk",
          focusTarget: [1.8, 0.0, -0.6],
        });
        parts.push({
          id: "t_collar",
          name: "Distribution T-Junction Collar",
          kind: "t_collar",
          x: 2.0,
          y: 0.0,
          z: -1.2,
          startFrame: bf.startFrame,
          sfxTag: "build-clunk",
        });
        parts.push({
          id: "hydrant",
          name: "Municipal Fire Hydrant",
          kind: "hydrant",
          x: 2.0,
          y: 0.0,
          z: 0.0,
          startFrame: bf.startFrame,
          sfxTag: "heavy-drop",
          focusTarget: [1.8, 0.0, -0.6],
        });
        sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "build-clunk", volume: 0.65 });
      } else if (i === beatCount - 1) {
        parts.push({
          id: "house",
          name: "Residential Cutaway House & Tap",
          kind: "house",
          x: 3.8,
          y: 0.0,
          z: 0.0,
          startFrame: bf.startFrame,
          sfxTag: "heavy-drop",
          focusTarget: [3.4, 0.0, 0.95],
        });
        sfxCues.push({ timeSec: bf.startFrame / fps, sfxTag: "heavy-drop", volume: 0.65 });
      }
    }

    if (!parts.some((p) => p.kind === "house")) {
      const lastBf = beatFrames[beatFrames.length - 1];
      parts.push({
        id: "house",
        name: "Residential Cutaway House & Tap",
        kind: "house",
        x: 3.8,
        y: 0.0,
        z: 0.0,
        startFrame: lastBf.startFrame,
        sfxTag: "heavy-drop",
        focusTarget: [3.4, 0.0, 0.95],
      });
    }

    // Pipe 1: Groundwater Suction Main
    const pumpPart = parts.find((p) => p.kind === "pump");
    const p1Start = pumpPart ? pumpPart.startFrame : beatFrames[0].startFrame;
    pipes.push({
      id: "pipe_intake",
      name: "Groundwater Suction Main",
      points: [
        [-3.8, 0.0, -3.5],
        [-3.8, 0.0, -1.2],
        [-2.2, 0.0, -1.2],
        [-2.2, 0.0, 0.4],
      ],
      radius: 0.09,
      startFrame: p1Start,
      endFrame: p1Start + 24,
      hasFlow: true,
      flowStartFrame: p1Start + 25,
    });
    sfxCues.push({ timeSec: p1Start / fps, sfxTag: "pipe-whoosh", volume: 0.60 });

    // Pipe 2: Tower Supply Feeder
    const towerPart = parts.find((p) => p.kind === "tower");
    const p2Start = towerPart ? towerPart.startFrame : beatFrames[1].startFrame;
    pipes.push({
      id: "pipe_riser",
      name: "Tower Supply Feeder",
      points: [
        [-2.2, 0.0, 0.6],
        [-0.5, 0.0, 0.6],
      ],
      radius: 0.095,
      startFrame: p2Start,
      endFrame: p2Start + 24,
      hasFlow: true,
      flowStartFrame: p2Start + 25,
    });
    sfxCues.push({ timeSec: p2Start / fps, sfxTag: "pipe-whoosh", volume: 0.60 });

    // Pipe 3: Underground Gravity Main & Hydrant Riser
    const valvePart = parts.find((p) => p.kind === "valve");
    const p3Start = valvePart ? valvePart.startFrame : beatFrames[2].startFrame;
    pipes.push({
      id: "pipe_main",
      name: "Underground Gravity Main",
      points: [
        [-0.5, 0.0, 2.8],
        [-0.5, 0.0, 0.6],
        [-0.5, 0.0, 0.0],
        [-0.5, 0.0, -0.9],
        [-0.2, 0.0, -1.2],
        [1.5, 0.0, -1.2],
        [2.0, 0.0, -1.2],
        [3.2, 0.0, -1.2],
      ],
      radius: 0.095,
      startFrame: p3Start,
      endFrame: p3Start + 24,
      hasFlow: true,
      flowStartFrame: p3Start + 25,
    });
    pipes.push({
      id: "pipe_hydrant",
      name: "Municipal Fire Hydrant Riser",
      points: [
        [2.0, 0.0, -1.2],
        [2.0, 0.0, 0.0],
      ],
      radius: 0.075,
      startFrame: p3Start,
      endFrame: p3Start + 18,
      hasFlow: true,
      flowStartFrame: p3Start + 20,
    });
    sfxCues.push({ timeSec: p3Start / fps, sfxTag: "pipe-whoosh", volume: 0.60 });

    // Pipe 4: Home Service Connection
    const housePart = parts.find((p) => p.kind === "house");
    const p4Start = housePart ? housePart.startFrame : beatFrames[beatFrames.length - 1].startFrame;
    pipes.push({
      id: "pipe_service",
      name: "Home Service Connection to Tap",
      points: [
        [3.2, 0.0, -1.2],
        [3.5, 0.0, -1.1],
        [3.6, 0.0, -0.7],
        [3.6, 0.0, 0.0],
        [3.6, 0.0, 0.95],
      ],
      radius: 0.075,
      startFrame: p4Start,
      endFrame: p4Start + 20,
      hasFlow: true,
      flowStartFrame: p4Start + 22,
    });
    sfxCues.push({ timeSec: p4Start / fps, sfxTag: "pipe-whoosh", volume: 0.60 });
  }

  // Camera beats
  const beats: BlenderBeatCameraSpec[] = beatFrames.map((bf) => {
    const part = parts.find((p) => p.startFrame >= bf.startFrame && p.startFrame <= bf.endFrame);
    return {
      beatIndex: bf.beatIndex,
      startFrame: bf.startFrame,
      endFrame: bf.endFrame,
      focusPos: part?.focusTarget || [0.0, -0.3, 0.0],
    };
  });

  return {
    totalFrames,
    fps,
    engine: "BLENDER_EEVEE",
    parts,
    pipes,
    beats,
    sfxCues,
  };
}

/**
 * Deterministically generates `scene.py` from `BlenderSceneSpec`.
 * Imports `scripts/blender/kit.py` so no AI code hallucination occurs.
 */
export function generateBlenderSceneScript(
  spec: BlenderSceneSpec,
  options?: {
    kitPath?: string;
    outputPath?: string;
    engine?: string;
  },
): string {
  const kitPath = options?.kitPath || path.resolve(process.cwd(), "scripts", "blender", "kit.py");
  const kitDir = path.dirname(kitPath).replace(/\\/g, "/");
  const outputPath = options?.outputPath ? options.outputPath.replace(/\\/g, "/") : "";
  const engine = options?.engine || spec.engine || "BLENDER_EEVEE";

  const isHydro = spec.parts.some((p) => ["hydro_dam", "penstock", "turbine"].includes(p.kind));

  const lines: string[] = [
    `# Auto-generated Blender 3D Build-Up Explainer scene`,
    `import sys, os, math, bpy`,
    `sys.path.insert(0, r"${kitDir}")`,
    `import kit`,
    ``,
    `kit.clear_scene()`,
    `kit.build_environment(total_frames=${spec.totalFrames}, engine="${engine}", is_hydro=${isHydro ? "True" : "False"})`,
    ``,
    `# Reusable multi-part 3D components`,
  ];

  for (const part of spec.parts) {
    if (part.kind === "hydro_dam") {
      lines.push(`kit.add_hydro_dam(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame}, total_frames=${spec.totalFrames})`);
    } else if (part.kind === "trash_rack") {
      lines.push(`kit.add_trash_rack(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "penstock") {
      lines.push(`kit.add_penstock_tunnel(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "turbine") {
      lines.push(`kit.add_hydro_turbine(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame}, total_frames=${spec.totalFrames})`);
    } else if (part.kind === "draft_tube") {
      lines.push(`kit.add_draft_tube(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "generator") {
      lines.push(`kit.add_hydro_generator(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame}, total_frames=${spec.totalFrames})`);
    } else if (part.kind === "transformer") {
      lines.push(`kit.add_transformer_and_pylon(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame}, total_frames=${spec.totalFrames})`);
    } else if (part.kind === "spillway_house") {
      lines.push(`kit.add_spillway_and_lit_house(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame}, total_frames=${spec.totalFrames})`);
    } else if (part.kind === "generator_house") {
      lines.push(`kit.add_generator_and_house(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame}, total_frames=${spec.totalFrames})`);
    } else if (part.kind === "house") {
      lines.push(`kit.add_house(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "tower") {
      lines.push(`kit.add_water_tower(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "pump") {
      lines.push(`kit.add_pump(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "valve") {
      lines.push(`kit.add_valve(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "hydrant") {
      lines.push(`kit.add_hydrant(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else if (part.kind === "t_collar") {
      lines.push(`kit.add_flanged_t_collar(x=${part.x}, y=${part.y}, z=${part.z}, start_frame=${part.startFrame})`);
    } else {
      lines.push(`kit.add_beveled_box("${part.id}", (${part.x}, ${part.y}, ${part.z}), (1.0, 1.0, 1.0))`);
    }
  }

  lines.push(``, `# 3D Extruding Pipe Paths`);
  for (const pipe of spec.pipes) {
    if (isHydro && ["penstock_pipe", "tailrace_pipe", "power_cables"].includes(pipe.id)) {
      // In hydro mode, kit.add_penstock_tunnel, kit.add_hydro_turbine, and kit.add_generator_and_house build
      // the authentic open gunmetal half-pipe channel, nested cyan core, tailrace, and catenary lines
      continue;
    }
    const ptsStr = JSON.stringify(pipe.points);
    lines.push(
      `kit.add_pipe_path("${pipe.id}", ${ptsStr}, radius=${pipe.radius}, start_frame=${pipe.startFrame}, end_frame=${pipe.endFrame})`,
    );
    if (pipe.hasFlow) {
      const flowStart = pipe.flowStartFrame ?? pipe.endFrame;
      lines.push(
        `kit.add_water_flow("${pipe.id}_flow", ${ptsStr}, radius=${pipe.radius * 0.75}, start_frame=${flowStart}, total_frames=${spec.totalFrames})`,
      );
    }
  }

  lines.push(``, `# Camera Rig Push-ins and Pull-backs`);
  const beatsJson = JSON.stringify(
    spec.beats.map((b) => ({
      start_frame: b.startFrame,
      end_frame: b.endFrame,
      focus_pos: b.focusPos,
    })),
  );
  lines.push(`kit.setup_camera_rig(${beatsJson}, total_frames=${spec.totalFrames})`);

  // Assert and clean zero missing textures before rendering
  lines.push(``, `# Validate and ensure zero missing textures (zero magenta)`);
  lines.push(`kit.validate_scene_textures_and_materials()`);

  if (outputPath) {
    const isSingleImage = outputPath.endsWith(".png") && !outputPath.includes("frames");
    const framesDir = outputPath.endsWith(".mp4")
      ? path.join(path.dirname(outputPath), "frames").replace(/\\/g, "/")
      : path.dirname(outputPath).replace(/\\/g, "/");
    const frameFilePrefix = isSingleImage ? outputPath.replace(/\\/g, "/") : `${framesDir}/frame_`;
    const targetDir = path.dirname(frameFilePrefix).replace(/\\/g, "/");

    lines.push(
      ``,
      `# Target output video: ${outputPath}`,
      `# Render output configuration: 30fps frames`,
      `import os`,
      `os.makedirs(r"${targetDir}", exist_ok=True)`,
      `scene = bpy.context.scene`,
      `scene.render.image_settings.file_format = 'PNG'`,
      `scene.render.image_settings.color_mode = 'RGB'`,
      `scene.render.filepath = os.path.abspath(r"${frameFilePrefix}")`,
    );
  }

  return lines.join("\n");
}

/**
 * Renders the generated Blender 3D scene script using headless Blender.
 */
export async function renderBlenderScene(
  scriptPath: string,
  outVideoPath: string,
  options?: {
    blenderPath?: string;
    timeoutMs?: number;
    fps?: number;
  },
): Promise<{ videoPath: string; renderTimeSec: number }> {
  const e = env();
  const info = await detectBlender(options?.blenderPath);

  if (e.MOCK_MODE || !info.available) {
    // In MOCK_MODE, generate a clean mock video clip using lavfi testsrc
    await mkdir(path.dirname(outVideoPath), { recursive: true });
    await runFfmpeg([
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=1080x1920:rate=30:duration=4",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-y",
      outVideoPath,
    ]);
    return { videoPath: outVideoPath, renderTimeSec: 0.1 };
  }

  await mkdir(path.dirname(outVideoPath), { recursive: true });
  const framesDir = path.join(path.dirname(outVideoPath), "frames");
  await mkdir(framesDir, { recursive: true });

  const tStart = Date.now();
  const timeoutMs = options?.timeoutMs ?? 480000; // 8 min max

  // Run `blender --background --python scene.py --render-anim`
  const { stdout, stderr } = await execFileAsync(
    info.executablePath,
    ["--background", "--python", scriptPath, "--render-anim"],
    { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
  );

  const firstFrame = path.join(framesDir, "frame_0001.png");
  if (!fs.existsSync(firstFrame)) {
    throw new Error(
      `Blender rendering finished but frame_0001.png was not generated.\nBlender stdout:\n${(stdout || "").slice(-1500)}\nBlender stderr:\n${(stderr || "").slice(-1500)}`,
    );
  }

  // Encode rendered PNG frames into 30fps H.264 MP4 via ffmpeg
  const fps = options?.fps ?? 30;
  const framePattern = path.join(framesDir, "frame_%04d.png");
  await runFfmpeg([
    "-framerate",
    String(fps),
    "-i",
    framePattern,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-y",
    outVideoPath,
  ]);

  const tEnd = Date.now();
  const renderTimeSec = (tEnd - tStart) / 1000;

  return { videoPath: outVideoPath, renderTimeSec };
}

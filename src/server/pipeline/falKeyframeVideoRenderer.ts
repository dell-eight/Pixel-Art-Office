import fs from "node:fs";
import path from "node:path";
import { fal } from "@fal-ai/client";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import type { Recorder } from "./types";
import type { Script, ShotPlan } from "@/shared/schemas";

export const FAL_STYLE_ANCHOR =
  "Pocket Engineer reference: Bright stylized 3D architectural cutaway diorama—slight 8°–12° elevated front-isometric cross-section perspective, flat-shaded matte-clay surfaces, crisp light-gray cutaway wall rims (#E2E6EC) framing deep slate-charcoal recessed interiors (#232B36), vibrant clean fluid and material colors, bright 3-point studio daylight with soft contact shadows, zero 2D ink outlines, zero dark/muddy lighting, zero text or labels, 9:16 vertical";

export const FAL_KEYFRAME_PROMPTS = [
  // Beat 1: Dam & Reservoir Master Frame
  `${FAL_STYLE_ANCHOR}. A massive sloped concrete gravity dam blocking a rushing mountain river in a deep reservoir on the left, above a sculpted brown earth cross-section with a realistic brick-and-shingle suburban house on green grass to the far right (windows dark and unlit).`,
  // Beat 2: Penstock Cutaway
  "Keep the exact camera angle, lighting, sky, sculpted brown soil, dam, reservoir, and suburban house from image 1 completely locked. Only carve an open-front cutaway intake tunnel through the dam base and add a thick dark gunmetal-steel open-front sloping penstock pipe carrying rushing translucent cyan-blue water with white foam streaks down into the earth.",
  // Beat 3: Hydro Turbine Chamber
  "Keep the exact scene, dam, penstock pipe, soil, sky, and house from image 1 completely locked. Only carve a clean underground concrete cutaway powerhouse chamber right at the penstock exit, containing an unmistakable detailed brass-and-steel curved-blade Francis hydro turbine spinning under the blasting cyan water jet with white splash foam draining into a clear tailrace water channel.",
  // Beat 4: Generator, Pylon & Lit Suburban House
  "Keep the exact dam, penstock, turbine chamber, soil, and house from image 1 completely locked. Only add an upper concrete cutaway generator room above the turbine connected by a vertical steel drive shaft to an unmistakable industrial cylindrical generator with glowing bright copper stator coils, an outdoor ribbed step-up transformer, a tall steel-lattice transmission pylon in open air with black power cables reaching the suburban house, and make all windows of the suburban house glow bright warm yellow.",
];

export const FAL_VIDEO_MOTION_PROMPTS = [
  // Clip 1 (Beat 1)
  "Subtle calm 3D diorama animation, deep blue reservoir water gently rippling and pressing against the massive concrete gravity dam, soft clouds drifting, locked camera, zero morphing.",
  // Clip 2 (Beat 1 -> Beat 2)
  "Smooth clean 3D cutaway reveal: the intake tunnel slices open through the concrete dam and the dark steel penstock channel appears with bright cyan water and white foam rushing downward, locked scene, no distortion.",
  // Clip 3 (Beat 2 -> Beat 3)
  "Smooth clean 3D cutaway reveal: the underground concrete turbine chamber opens cleanly at the penstock exit and the detailed brass hydro turbine spins rapidly as cyan water blasts off its curved blades into the tailrace, locked scene.",
  // Clip 4 (Beat 3 -> Beat 4)
  "Smooth clean 3D cutaway reveal: the copper-coil generator spins on the vertical shaft, power flows across the ribbed transformer and steel transmission pylon cables, and the suburban house windows light up warm glowing yellow, locked scene.",
];

async function downloadFile(url: string, destPath: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buffer);
}

/**
 * Generates the 4 locked 9:16 master cutaway keyframes via Nano Banana 2 Edit-in-Place.
 * Step A of the Master-Frame Edit-in-Place + Start-to-End AI Video workflow.
 */
export async function generateFalKeyframes(params: {
  jobDir: string;
  rec?: Recorder;
  script?: Script;
}): Promise<{ keyframePaths: string[]; keyframeUrls: string[] }> {
  const { jobDir, rec } = params;
  const keyframesDir = path.join(jobDir, "keyframes");
  fs.mkdirSync(keyframesDir, { recursive: true });

  const e = env();
  const falKey = e.FAL_KEY || process.env.FAL_KEY;
  const isMock = e.MOCK_MODE || !falKey;

  const keyframePaths: string[] = [];
  const keyframeUrls: string[] = [];

  if (isMock) {
    console.log("[falKeyframeVideo] MOCK MODE active: generating mock 9:16 cutaway keyframes...");
    for (let i = 0; i < 4; i++) {
      const beatName = `beat${i + 1}.png`;
      const kp = path.join(keyframesDir, beatName);
      const rootKp = path.join(jobDir, beatName);
      // Generate clean 1080x1920 placeholder image
      await runFfmpeg([
        "-f",
        "lavfi",
        "-i",
        `color=c=#${i === 0 ? "1C222B" : i === 1 ? "223344" : i === 2 ? "1A334D" : "2B4466"}:s=1080x1920:d=1.0`,
        "-vframes",
        "1",
        "-y",
        kp,
      ]);
      fs.copyFileSync(kp, rootKp);
      keyframePaths.push(kp);
      keyframeUrls.push(`file://${kp.replace(/\\/g, "/")}`);
    }
    return { keyframePaths, keyframeUrls };
  }

  // Configure fal.ai client
  fal.config({ credentials: falKey });

  let previousUrl = "";

  for (let i = 0; i < 4; i++) {
    const beatIndex = i + 1;
    const prompt = FAL_KEYFRAME_PROMPTS[i];
    const beatName = `beat${beatIndex}.png`;
    const kp = path.join(keyframesDir, beatName);
    const rootKp = path.join(jobDir, beatName);

    console.log(`\n[falKeyframeVideo] Generating Beat ${beatIndex} keyframe via Nano Banana 2...`);
    await rec?.stageProgress?.("ILLUSTRATING", "illustrator", Math.round((i / 4) * 100), `Generating Beat ${beatIndex} keyframe (Nano Banana 2)`);

    let imageUrl = "";
    const costUsd = 0.08;

    if (i === 0) {
      // Beat 1: Initial Master Frame Generation
      const result: any = await fal.subscribe("fal-ai/nano-banana-2", {
        input: {
          prompt,
          aspect_ratio: "9:16",
          resolution: "1K",
          output_format: "png",
        },
      });
      imageUrl = result?.data?.images?.[0]?.url || result?.images?.[0]?.url;
    } else {
      // Beats 2-4: Master-Frame Edit-in-Place with reference URL
      const result: any = await fal.subscribe("fal-ai/nano-banana-2/edit", {
        input: {
          prompt,
          image_urls: [previousUrl],
          aspect_ratio: "9:16",
          resolution: "1K",
          output_format: "png",
        },
      });
      imageUrl = result?.data?.images?.[0]?.url || result?.images?.[0]?.url;
    }

    if (!imageUrl) {
      throw new Error(`Nano Banana 2 did not return an image URL for Beat ${beatIndex}`);
    }

    console.log(`[falKeyframeVideo] Beat ${beatIndex} image URL: ${imageUrl}`);
    await downloadFile(imageUrl, kp);
    fs.copyFileSync(kp, rootKp);

    keyframePaths.push(kp);
    keyframeUrls.push(imageUrl);
    previousUrl = imageUrl;

    if (rec && typeof rec.recordCost === "function") {
      await rec.recordCost({
        provider: "fal",
        model: i === 0 ? "fal-ai/nano-banana-2" : "fal-ai/nano-banana-2/edit",
        units: 1,
        estUsd: costUsd,
        actualUsd: costUsd,
      });
    }
  }

  return { keyframePaths, keyframeUrls };
}

/**
 * Generates 4 smooth 5-second start-to-end video clips via Kling Video (v2.6 Pro).
 * Step B of the Master-Frame Edit-in-Place + Start-to-End AI Video workflow.
 */
export async function generateFalVideoClips(params: {
  jobDir: string;
  keyframeUrls: string[];
  shotPlan: ShotPlan;
  rec?: Recorder;
}): Promise<string[]> {
  const { jobDir, keyframeUrls, shotPlan, rec } = params;
  const clipsDir = path.join(jobDir, "clips");
  fs.mkdirSync(clipsDir, { recursive: true });

  const e = env();
  const falKey = e.FAL_KEY || process.env.FAL_KEY;
  const isMock = e.MOCK_MODE || !falKey;

  const clipPaths: string[] = [];

  if (isMock) {
    console.log("[falKeyframeVideo] MOCK MODE active: generating mock 5s video clips...");
    for (let i = 0; i < 4; i++) {
      const cp = path.join(clipsDir, `shot${i}.mp4`);
      await runFfmpeg([
        "-f",
        "lavfi",
        "-i",
        `color=c=#${i === 0 ? "1C222B" : i === 1 ? "223344" : i === 2 ? "1A334D" : "2B4466"}:s=1080x1920:r=30:d=5.0`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "-y",
        cp,
      ]);
      clipPaths.push(cp);
    }
    return clipPaths;
  }

  fal.config({ credentials: falKey });

  for (let i = 0; i < 4; i++) {
    const cp = path.join(clipsDir, `shot${i}.mp4`);
    const prompt = FAL_VIDEO_MOTION_PROMPTS[i];
    const startUrl = keyframeUrls[i];
    const endUrl = i < 3 ? keyframeUrls[i + 1] : undefined;

    console.log(`\n[falKeyframeVideo] Generating Clip ${i + 1}/4 via Kling Video (Start-to-End Interpolation)...`);
    await rec?.stageProgress?.("ANIMATING", "animator", Math.round((i / 4) * 100), `Generating Clip ${i + 1}/4 (Kling Video)`);

    const inputPayload: Record<string, any> = {
      prompt,
      start_image_url: startUrl,
      image_url: startUrl,
      duration: 5,
      generate_audio: false,
    };

    if (endUrl) {
      inputPayload.end_image_url = endUrl;
    }

    const result: any = await fal.subscribe("fal-ai/kling-video/v2.6/pro/image-to-video", {
      input: inputPayload,
    });

    const videoUrl = result?.data?.video?.url || result?.video?.url;
    if (!videoUrl) {
      throw new Error(`Kling Video did not return a video URL for Clip ${i + 1}`);
    }

    console.log(`[falKeyframeVideo] Clip ${i + 1} video URL: ${videoUrl}`);
    await downloadFile(videoUrl, cp);
    clipPaths.push(cp);

    const costUsd = 0.35;
    if (rec && typeof rec.recordCost === "function") {
      await rec.recordCost({
        provider: "fal",
        model: "fal-ai/kling-video/v2.6/pro/image-to-video",
        units: 1,
        estUsd: costUsd,
        actualUsd: costUsd,
      });
    }
  }

  return clipPaths;
}

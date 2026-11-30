import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GeminiImageProvider, GeminiTextProvider } from "../src/server/providers/gemini";
import { MockImageProvider, pngSize } from "../src/server/providers/mock";

type Body = {
  generationConfig?: { imageConfig?: Record<string, unknown>; responseMimeType?: string };
  contents?: { parts: Record<string, unknown>[] }[];
  tools?: unknown[];
};

describe("Gemini provider: Pocket Engineer options", () => {
  let dir: string;
  let png: Buffer;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-peprov-"));
    const p = path.join(dir, "native.png");
    await new MockImageProvider().textToImage({ prompt: "x", size: { width: 540, height: 960 }, outPath: p });
    png = await readFile(p);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const imageFetch = (bodies: Body[]) => async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: png.toString("base64") } }] } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  it("sends imageConfig.imageSize, attaches reference images, and keeps the native output size", async () => {
    const bodies: Body[] = [];
    const ref = path.join(dir, "ref.png");
    await writeFile(ref, png);
    const provider = new GeminiImageProvider({ apiKey: "test-key", model: "m", fetchFn: imageFetch(bodies) as typeof fetch, timeoutMs: 2000, retry: { maxAttempts: 1 } });
    const out = path.join(dir, "out.png");
    const res = await provider.textToImage({
      prompt: "A kettle",
      size: { width: 1080, height: 1920 },
      outPath: out,
      referencePaths: [ref],
      imageSize: "2K",
      keepNativeSize: true,
    });
    expect(bodies[0].generationConfig?.imageConfig).toEqual({ aspectRatio: "9:16", imageSize: "2K" });
    const parts = bodies[0].contents![0].parts;
    expect(parts.filter((p) => "inlineData" in p)).toHaveLength(1);
    expect(res.size).toEqual({ width: 540, height: 960 });
    expect(await pngSize(out)).toEqual({ width: 540, height: 960 }); // not upscaled to 1080x1920
  });

  it("does not send imageSize for the existing modes, and still scales to the requested size", async () => {
    const bodies: Body[] = [];
    const provider = new GeminiImageProvider({ apiKey: "test-key", model: "m", fetchFn: imageFetch(bodies) as typeof fetch, timeoutMs: 5000, retry: { maxAttempts: 1 } });
    const out = path.join(dir, "legacy.png");
    await provider.textToImage({ prompt: "A kettle", size: { width: 1080, height: 1920 }, outPath: out });
    expect(bodies[0].generationConfig?.imageConfig).toEqual({ aspectRatio: "9:16" });
    expect(await pngSize(out)).toEqual({ width: 1080, height: 1920 });
  });

  it("enables search grounding only when asked, and returns the source urls", async () => {
    const bodies: Body[] = [];
    const fetchFn = async (_u: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: '{"ok":true}' }] },
              groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.com/a" } }, { web: { uri: "https://example.com/a" } }] },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const text = new GeminiTextProvider({ apiKey: "test-key", model: "m", fetchFn: fetchFn as typeof fetch, timeoutMs: 2000, retry: { maxAttempts: 1 } });

    const plain = await text.generate({ role: "producer", system: "s", user: "u", json: true, params: { grounding: true } });
    expect(bodies[0].tools).toBeUndefined();
    expect(bodies[0].generationConfig?.responseMimeType).toBe("application/json");
    expect(plain.meta.sources).toBeUndefined();

    const grounded = await text.generate({ role: "artDirector", system: "s", user: "u", json: true, params: { search_grounding: true } });
    expect(bodies[1].tools).toEqual([{ google_search: {} }]);
    expect(bodies[1].generationConfig?.responseMimeType).toBe("text/plain");
    expect(grounded.meta.sources).toEqual(["https://example.com/a"]);
  });
});

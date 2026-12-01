import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listFilms, resolveFilmDir, stageFromFiles, readStudioState } from "../src/server/peStudio/films";
import { fillLink, isInside, logFilm, LogError, safeName } from "../src/server/peStudio/logToSheet";
import { FILM_STAGES, STUDIO_DESKS, STUDIO_GRID, stageIndex } from "../src/shared/peStudio";

let root: string;
let drive: string;

const write = (rel: string, body = "x") => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "pe-studio-"));
  drive = fs.mkdtempSync(path.join(os.tmpdir(), "pe-drive-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(drive, { recursive: true, force: true });
});

const files = (o: Partial<Record<"script" | "voice" | "page" | "video" | "thumbnail" | "post", boolean>> = {}) => ({
  script: false,
  voice: false,
  page: false,
  video: false,
  thumbnail: false,
  post: false,
  ...o,
});

describe("film stage from files", () => {
  it("follows the pipeline order", () => {
    expect(stageFromFiles(files(), false)).toBe("empty");
    expect(stageFromFiles(files({ script: true }), false)).toBe("drafted");
    expect(stageFromFiles(files({ script: true, voice: true }), false)).toBe("voiced");
    expect(stageFromFiles(files({ script: true, voice: true, page: true }), false)).toBe("drawn");
    expect(stageFromFiles(files({ page: true, video: true }), false)).toBe("rendered");
    expect(stageFromFiles(files({ page: true, video: true, thumbnail: true }), false)).toBe("thumbnail");
    expect(stageFromFiles(files({ page: true, video: true, thumbnail: true, post: true }), false)).toBe("ready");
    expect(stageFromFiles(files({ post: true }), true)).toBe("logged");
  });
  it("orders stages", () => {
    expect(stageIndex("logged")).toBe(FILM_STAGES.length - 1);
    expect(stageIndex("empty")).toBe(0);
  });
});

describe("studio floor layout", () => {
  it("keeps every desk on the grid and desks apart", () => {
    const seen = new Set<string>();
    for (const d of STUDIO_DESKS) {
      expect(d.col).toBeGreaterThanOrEqual(1);
      expect(d.col + 3).toBeLessThan(STUDIO_GRID.cols - 3); // clear of the gate doors
      expect(d.row + 3).toBeLessThan(STUDIO_GRID.rows);
      const k = `${d.col},${d.row}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    expect(new Set(STUDIO_DESKS.map((d) => d.id)).size).toBe(STUDIO_DESKS.length);
  });
});

describe("film folder access", () => {
  it("accepts a plain folder name and rejects anything that could leave the root", () => {
    write("Film A/script.json", "{}");
    expect(resolveFilmDir("Film A", root)).toBe(path.join(root, "Film A"));
    for (const bad of ["", "..", ".", "../x", "Film A/..", "a/b", "a\\b", "C:\\Windows", "missing"]) {
      expect(resolveFilmDir(bad, root)).toBeNull();
    }
  });
  it("isInside is strict", () => {
    expect(isInside(root, path.join(root, "a", "b"))).toBe(true);
    expect(isInside(root, path.join(root, "..", "evil"))).toBe(false);
    expect(isInside(path.join(root, "a"), path.join(root, "ab"))).toBe(false);
  });
});

describe("listFilms", () => {
  it("lists film folders, skips others, and returns [] for a missing root", () => {
    write("Lemo - Thermos/script.json", JSON.stringify({ title: "Thermos" }));
    write("Lemo - Thermos/voice/voice.mp3");
    write("Lemo - Thermos/voice/words.json");
    write("kettle/index.html");
    write("kettle/kettle.mp4");
    write("_thumbnails/a.png");
    write("Episode 1 - Lock/images/a.png");
    const films = listFilms(root);
    expect(films.map((f) => f.name).sort()).toEqual(["Lemo - Thermos", "kettle"]);
    expect(films.find((f) => f.name === "Lemo - Thermos")).toMatchObject({ title: "Thermos", stage: "voiced" });
    expect(films.find((f) => f.name === "kettle")?.stage).toBe("rendered");
    expect(listFilms(path.join(root, "nope"))).toEqual([]);
  });
});

function readyFilm(extra: Record<string, unknown> = {}) {
  write("Film/how-it-works.mp4", "video-bytes");
  write("Film/thumbnail.png", "png-bytes");
  write("Film/script.json", "{}");
  write(
    "Film/post.json",
    JSON.stringify({
      title: "How it: works?",
      caption: "Cap",
      video: "how-it-works.mp4",
      thumbnail: "thumbnail.png",
      topic: "T",
      hook: "H",
      ...extra,
    }),
  );
  return path.join(root, "Film");
}

const okFetch = (res: object) => (async () => new Response(JSON.stringify(res))) as unknown as typeof fetch;

describe("logFilm", () => {
  it("safeName strips characters Windows rejects", () => {
    expect(safeName('  a<b>:"c"/d\\e|f?g*  h ')).toBe("abcdefg h");
  });

  it("dry run changes nothing and shows the row", async () => {
    const dir = readyFilm();
    const r = await logFilm(dir, { dryRun: true, driveDir: drive, root });
    expect(r).toMatchObject({ ok: true, dryRun: true, fileName: "How it works.mp4" });
    expect((r.row as { status: string }).status).toBe("Ready to post");
    expect(fs.readdirSync(drive)).toEqual([]);
    expect(readStudioState(dir).logged).toBeUndefined();
  });

  it("copies to Drive, posts the row, and remembers it", async () => {
    const dir = readyFilm();
    let body: { action: string; row: { thumbnailFile: string } } | undefined;
    const fetchImpl = (async (_u: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ ok: true, rowNumber: 12, slot: "2026-12-02 09:00", updated: false, driveLink: null }));
    }) as unknown as typeof fetch;
    const r = await logFilm(dir, { driveDir: drive, root, sheet: { url: "https://x/exec", secret: "s3cret-value", fetchImpl } });
    expect(r).toMatchObject({ ok: true, rowNumber: 12, slot: "2026-12-02 09:00" });
    expect(fs.readFileSync(path.join(drive, "How it works.mp4"), "utf8")).toBe("video-bytes");
    expect(fs.readFileSync(path.join(drive, "Thumbnails", "How it works-thumbnail.png"), "utf8")).toBe("png-bytes");
    expect(body?.action).toBe("log");
    expect(body?.row.thumbnailFile).toBe("How it works-thumbnail.png");
    expect(readStudioState(dir).logged).toMatchObject({ rowNumber: 12, driveLink: null });
    expect(JSON.stringify(readStudioState(dir))).not.toContain("s3cret-value");
    expect(listFilms(root)[0].stage).toBe("logged");
  });

  it("fills the Drive link later", async () => {
    const dir = readyFilm();
    await logFilm(dir, { driveDir: drive, root, sheet: { url: "u", secret: "s", fetchImpl: okFetch({ ok: true, rowNumber: 3, slot: "s" }) } });
    const r = await fillLink(dir, { sheet: { url: "u", secret: "s", fetchImpl: okFetch({ ok: true, driveLink: "https://drive/x" }) } });
    expect(r.driveLink).toBe("https://drive/x");
    expect(readStudioState(dir).logged?.driveLink).toBe("https://drive/x");
  });

  it("refuses a video or thumbnail outside the film folder", async () => {
    write("outside.mp4");
    const dir = readyFilm({ video: "../outside.mp4" });
    await expect(logFilm(dir, { dryRun: true, driveDir: drive, root })).rejects.toThrow(/inside the film folder/);
    const dir2 = readyFilm({ thumbnail: "../outside.mp4" });
    await expect(logFilm(dir2, { dryRun: true, driveDir: drive, root })).rejects.toThrow(/thumbnail must be inside/);
  });

  it("fails clearly when setup or files are missing", async () => {
    const dir = readyFilm();
    await expect(logFilm(dir, { driveDir: path.join(drive, "gone"), root })).rejects.toThrow(/Drive folder not found/);
    await expect(
      logFilm(dir, { driveDir: drive, root, sheet: { url: "", secret: "", fetchImpl: fetch } }),
    ).rejects.toBeInstanceOf(LogError);
    write("Empty/script.json", "{}");
    await expect(logFilm(path.join(root, "Empty"), { dryRun: true, root })).rejects.toThrow(/No post.json/);
  });

  it("reports a webhook that is not JSON", async () => {
    const dir = readyFilm();
    const fetchImpl = (async () => new Response("<html>login</html>", { status: 200 })) as unknown as typeof fetch;
    await expect(logFilm(dir, { driveDir: drive, root, sheet: { url: "u", secret: "s", fetchImpl } })).rejects.toThrow(/did not return JSON/);
  });
});

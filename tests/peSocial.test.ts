import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFfmpeg } from "../src/server/ffmpeg";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { PE_MOCK_PLAN } from "../src/server/providers/mock/peFixtures";
import { asQuestion, buildPePost, buildPePostText, cleanAnswer, manilaDateKey, nextFreeSlot, orderPlatforms, slotIso, toSocialPackage } from "../src/shared/peSocial";
import { PE_AI_LABEL_REMINDER, PE_HASHTAGS, PE_POST_PROMPT_LINE } from "../src/shared/pocketEngineer";
import { SocialSchema } from "../src/shared/schemas";

describe("post text", () => {
  it("is exactly: hook question, one-line answer, next-machine prompt, blank line, the five hashtags", () => {
    const text = buildPePostText("How does a kettle know when to switch itself off?", "A steam-sensing metal disc bends and cuts the power.");
    expect(text).toBe(
      [
        "How does a kettle know when to switch itself off?",
        "A steam-sensing metal disc bends and cuts the power.",
        "What machine should we slice open next? 👇",
        "",
        "#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM",
      ].join("\n"),
    );
    expect(PE_POST_PROMPT_LINE).toBe("What machine should we slice open next? 👇");
  });

  it("turns the hook into a question and keeps the answer to one clean line", () => {
    expect(asQuestion("Why does a kettle click off")).toBe("Why does a kettle click off?");
    expect(asQuestion("Why does it click off?.")).toBe("Why does it click off?");
    expect(cleanAnswer("  A disc\nbends   and cuts power. #kettle #stem ")).toBe("A disc bends and cuts power.");
  });

  it("always carries the five fixed hashtags in order, AI label on, and the Meta Planner reminder", () => {
    const post = buildPePost(PE_MOCK_PLAN, "A metal disc bends and cuts the power.", "2026-12-01T19:00:00+08:00");
    expect(post.hashtags).toEqual([...PE_HASHTAGS]);
    expect(post.hashtags).toEqual(["#PocketEngineer", "#HowItWorks", "#Engineering", "#ScienceExplained", "#STEM"]);
    expect(post.aiLabel).toBe(true);
    expect(post.aiLabelReminder).toBe(PE_AI_LABEL_REMINDER);
    expect(post.scheduledFor).toBe("2026-12-01T19:00:00+08:00");
    expect(post.timezone).toBe("Asia/Manila");
    expect(post.postText.split("\n")[0]).toBe("How does a kettle know when to switch itself off?");
    expect(post.postText.endsWith(PE_HASHTAGS.join(" "))).toBe(true);
  });

  it("reuses one caption on every platform, Facebook first, and satisfies SocialSchema", () => {
    expect(orderPlatforms(["tiktok", "youtube"])).toEqual(["facebook", "tiktok", "youtube"]);
    expect(orderPlatforms(["facebook", "tiktok"])).toEqual(["facebook", "tiktok"]);
    expect(orderPlatforms([])).toEqual(["facebook"]);
    const post = buildPePost(PE_MOCK_PLAN, "A metal disc bends and cuts the power.", "2026-12-01T19:00:00+08:00");
    const social = toSocialPackage(post, ["tiktok", "instagram", "youtube"]);
    expect(SocialSchema.safeParse(social).success).toBe(true);
    expect(social.posts.map((p) => p.platform)).toEqual(["facebook", "tiktok", "instagram", "youtube"]);
    expect(new Set(social.posts.map((p) => p.caption)).size).toBe(1);
    expect(social.posts.every((p) => p.aiLabelFlag === true && p.plannedPostTime === post.scheduledFor)).toBe(true);
    expect(social.posts.every((p) => p.hashtags.join(" ") === PE_HASHTAGS.join(" "))).toBe(true);
    expect(social.posts.find((p) => p.platform === "youtube")?.title?.length).toBeLessThanOrEqual(70);
  });
});

describe("daily slot", () => {
  const at = (iso: string) => new Date(iso);
  it("uses today when the time has not passed (Asia/Manila), otherwise tomorrow", () => {
    // 2026-12-01 03:00 UTC = 11:00 Manila -> 19:00 same day
    expect(nextFreeSlot({ now: at("2026-12-01T03:00:00Z"), time: "19:00" })).toBe("2026-12-01T19:00:00+08:00");
    // 12:00 UTC = 20:00 Manila -> tomorrow
    expect(nextFreeSlot({ now: at("2026-12-01T12:00:00Z"), time: "19:00" })).toBe("2026-12-02T19:00:00+08:00");
  });

  it("uses the Manila date, not the UTC date", () => {
    // 2026-12-01 17:30 UTC = 2026-12-02 01:30 Manila
    expect(manilaDateKey(at("2026-12-01T17:30:00Z"))).toBe("2026-12-02");
    expect(nextFreeSlot({ now: at("2026-12-01T17:30:00Z"), time: "19:00" })).toBe("2026-12-02T19:00:00+08:00");
  });

  it("skips days that are already taken, keeping the same time every day", () => {
    const taken = ["2026-12-01T19:00:00+08:00", "2026-12-02T19:00:00+08:00", "2026-12-04T19:00:00+08:00"];
    expect(nextFreeSlot({ now: at("2026-12-01T03:00:00Z"), taken, time: "19:00" })).toBe("2026-12-03T19:00:00+08:00");
    expect(nextFreeSlot({ now: at("2026-12-01T03:00:00Z"), taken: [...taken, "2026-12-03T19:00:00+08:00"], time: "19:00" })).toBe("2026-12-05T19:00:00+08:00");
    // a slot held in another offset counts by its Manila day
    expect(nextFreeSlot({ now: at("2026-12-01T03:00:00Z"), taken: ["2026-12-01T11:00:00Z"], time: "19:00" })).toBe("2026-12-02T19:00:00+08:00");
  });

  it("seven episodes get seven consecutive days at one time, across a month end", () => {
    const taken: string[] = [];
    const slots: string[] = [];
    for (let i = 0; i < 7; i++) {
      const s = nextFreeSlot({ now: at("2026-12-28T03:00:00Z"), taken, time: "19:00" });
      taken.push(s);
      slots.push(s);
    }
    expect(slots.map((s) => s.slice(0, 10))).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(new Set(slots.map((s) => s.slice(10))).size).toBe(1);
    expect(slotIso("2026-12-01", "07:05")).toBe("2026-12-01T07:05:00+08:00");
  });
});

describe("mock pipeline: Gate 3 -> post -> READY_TO_POST -> DONE", () => {
  let dir: string;
  let tinyExport: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe9-"));
    tinyExport = path.join(dir, "tiny.mp4");
    await runFfmpeg(["-y", "-f", "lavfi", "-i", "testsrc2=s=108x192:r=30:d=2", "-f", "lavfi", "-i", "sine=frequency=300:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", tinyExport]);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function runToDone(jobDir: string, outRoot: string, rec: ConsoleRecorder, episodeNumber: number, machine: string) {
    const brief = { topic: machine, machine, audience: "general", platforms: ["tiktok" as const], tone: "curious", mode: "pocket-engineer" as const, episodeNumber };
    const opts = { autoApproveGates: false, peOutputRoot: outRoot, peAnimatic: false, peExportVisionQc: false, peNow: () => new Date("2026-12-01T03:00:00Z"), pePostTime: "19:00" };
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("SCRIPT_REVIEW", "approved");
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("KEYFRAME_REVIEW", "approved");
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("CLIP_REVIEW", "approved");
    const waiting = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(waiting.state).toBe("AWAITING_EDIT");
    const { copyFile, mkdir } = await import("node:fs/promises");
    const exportDir = path.join(outRoot, `Episode ${episodeNumber} — ${machine}`, "Final Output");
    await mkdir(exportDir, { recursive: true });
    await copyFile(tinyExport, path.join(exportDir, "capcut-export.mp4"));
    expect((await runStateMachinePipeline(brief, jobDir, rec, opts)).state).toBe("FINAL_REVIEW");
    rec.setGateDecision("FINAL_REVIEW", "approved", "export checked by hand");
    return runStateMachinePipeline(brief, jobDir, rec, opts);
  }

  it("reaches READY_TO_POST then DONE with post text in the exact format and a calendar slot", async () => {
    const registry = new Map<string, string>();
    const rec = new ConsoleRecorder(false);
    rec.slotRegistry = registry;
    const jobDir = path.join(dir, "job1");
    const outRoot = path.join(dir, "PE1");
    const res = await runToDone(jobDir, outRoot, rec, 1, "Electric Kettle");
    expect(res.state).toBe("DONE");

    const states = rec.events.filter((e) => e.kind === "state").map((e) => e.stage);
    expect(states.slice(-2)).toEqual(["READY_TO_POST", "DONE"]);
    expect(rec.events.filter((e) => e.kind === "stage:start").map((e) => e.stage).slice(-3)).toEqual(["VOICING", "EDITING", "SOCIAL"]);

    const post = JSON.parse(await readFile(path.join(jobDir, "post.json"), "utf8"));
    expect(post.postText).toBe(
      "How does a kettle know when to switch itself off?\nA steam-sensing metal disc bends and cuts the power.\nWhat machine should we slice open next? 👇\n\n#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM",
    );
    expect(post.scheduledFor).toBe("2026-12-01T19:00:00+08:00");
    expect(post.aiLabel).toBe(true);
    expect(post.aiLabelReminder).toContain("AI label");

    const social = SocialSchema.parse(JSON.parse(await readFile(path.join(jobDir, "social.json"), "utf8")));
    expect(social.posts[0].platform).toBe("facebook");
    expect(social.posts.every((p) => p.plannedPostTime === post.scheduledFor)).toBe(true);
  }, 600_000);

  it("writes the export bundle (final MP4, cover, post text, SRT, plan) and the episode-folder copies", async () => {
    const jobDir = path.join(dir, "job1");
    const exportDir = path.join(jobDir, "export");
    for (const f of ["final.mp4", "cover.jpg", "post.txt", "captions.srt", "episode-plan.md", "README.txt", "export.zip"]) {
      expect(existsSync(path.join(exportDir, f)), f).toBe(true);
    }
    expect(await readFile(path.join(exportDir, "README.txt"), "utf8")).toContain("AI label");
    const episode = path.join(dir, "PE1", "Episode 1 — Electric Kettle");
    expect(existsSync(path.join(episode, "post.txt"))).toBe(true);
    expect(existsSync(path.join(episode, "post-pack.zip"))).toBe(true);
    expect((await readFile(path.join(episode, "post.txt"), "utf8")).trim()).toBe((await readFile(path.join(exportDir, "post.txt"), "utf8")).trim());
  });

  it("two episodes get consecutive daily slots at the same time", async () => {
    const registry = new Map<string, string>();
    const slots: string[] = [];
    for (const n of [1, 2]) {
      const rec = new ConsoleRecorder(false);
      rec.slotRegistry = registry;
      const jobDir = path.join(dir, `slots-${n}`);
      await runToDone(jobDir, path.join(dir, `PE-slots-${n}`), rec, n, "Electric Kettle");
      slots.push(JSON.parse(await readFile(path.join(jobDir, "post.json"), "utf8")).scheduledFor);
    }
    expect(slots).toEqual(["2026-12-01T19:00:00+08:00", "2026-12-02T19:00:00+08:00"]);
  }, 900_000);
});

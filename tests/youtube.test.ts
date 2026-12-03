import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isoSeconds, readYouTube, readYouTubeOwnerStats, youtubeAnalyticsConfigured, youtubeConfigured } from "@/server/studio/youtube";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("isoSeconds", () => {
  it("reads YouTube durations", () => {
    expect(isoSeconds("PT45S")).toBe(45);
    expect(isoSeconds("PT1M5S")).toBe(65);
    expect(isoSeconds("PT1H2M3S")).toBe(3723);
    expect(isoSeconds("P0D")).toBe(0);
  });
  it("returns null for anything else", () => {
    expect(isoSeconds(undefined)).toBeNull();
    expect(isoSeconds("45 s")).toBeNull();
  });
});

describe("readYouTube", () => {
  beforeEach(() => {
    process.env.PE_YOUTUBE_API_KEY = "test-key";
    process.env.PE_YOUTUBE_CHANNEL_ID = "UCtestchannel0000000000";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PE_YOUTUBE_API_KEY;
    delete process.env.PE_YOUTUBE_CHANNEL_ID;
  });

  it("is configured only when both keys are set", () => {
    expect(youtubeConfigured()).toBe(true);
    delete process.env.PE_YOUTUBE_CHANNEL_ID;
    expect(youtubeConfigured()).toBe(false);
  });

  it("returns subscribers and only the Shorts, with their numbers", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.includes("/channels?")) return json({ items: [{ statistics: { subscriberCount: "1234" }, contentDetails: { relatedPlaylists: { uploads: "UUtestchannel0000000000" } } }] });
        if (url.includes("/playlistItems?")) return json({ items: [{ contentDetails: { videoId: "short000001" } }, { contentDetails: { videoId: "long0000002" } }, { contentDetails: { videoId: "short000003" } }] });
        return json({
          items: [
            { id: "short000001", snippet: { title: "Espresso isn't squeezed", description: "A pump pushes water" }, contentDetails: { duration: "PT49S" }, statistics: { viewCount: "900", likeCount: "40", commentCount: "3" } },
            { id: "long0000002", snippet: { title: "A long video" }, contentDetails: { duration: "PT12M" }, statistics: { viewCount: "5" } },
            { id: "short000003", snippet: { title: "Hidden likes" }, contentDetails: { duration: "PT1M" }, statistics: { viewCount: "10" } },
          ],
        });
      }),
    );
    const r = await readYouTube();
    expect(r.followers).toBe(1234);
    expect(r.videos.map((v) => v.id)).toEqual(["short000001", "short000003"]);
    expect(r.videos[0]).toMatchObject({ url: "https://www.youtube.com/shorts/short000001", views: 900, likes: 40, comments: 3, seconds: 49 });
    // likes and comments the channel hides are null, not zero
    expect(r.videos[1]).toMatchObject({ views: 10, likes: null, comments: null });
    expect(calls.every((u) => u.includes("key=test-key"))).toBe(true);
  });

  it("gives no follower total when the channel hides it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/channels?")) return json({ items: [{ statistics: { subscriberCount: "0", hiddenSubscriberCount: true }, contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] });
        return json({ items: [] });
      }),
    );
    expect((await readYouTube()).followers).toBeNull();
  });

  it("says so when the channel id is wrong, and passes on API errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ items: [] })));
    await expect(readYouTube()).rejects.toThrow(/no channel/);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { message: "API key not valid" } }, 400)));
    await expect(readYouTube()).rejects.toThrow("API key not valid");
  });
});

describe("readYouTubeOwnerStats", () => {
  beforeEach(() => {
    process.env.PE_YOUTUBE_CLIENT_ID = "id";
    process.env.PE_YOUTUBE_CLIENT_SECRET = "secret";
    process.env.PE_YOUTUBE_REFRESH_TOKEN = "refresh";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ["PE_YOUTUBE_CLIENT_ID", "PE_YOUTUBE_CLIENT_SECRET", "PE_YOUTUBE_REFRESH_TOKEN"]) delete process.env[k];
  });

  it("is configured only when all three sign-in values are set", () => {
    expect(youtubeAnalyticsConfigured()).toBe(true);
    delete process.env.PE_YOUTUBE_REFRESH_TOKEN;
    expect(youtubeAnalyticsConfigured()).toBe(false);
  });

  it("reads shares, watch time and retention per video, whatever the column order", async () => {
    const seen: { url: string; auth?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        seen.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
        if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok" });
        return json({
          columnHeaders: [{ name: "video" }, { name: "averageViewPercentage" }, { name: "views" }, { name: "shares" }, { name: "averageViewDuration" }],
          rows: [
            ["abc12345678", 71.234, 900, 12, 31.456],
            ["xyz12345678", 40, 5, 0, 9],
          ],
        });
      }),
    );
    const m = await readYouTubeOwnerStats(new Date("2026-12-04T10:00:00Z"));
    expect(m.get("abc12345678")).toEqual({ views: 900, shares: 12, avgWatchSec: 31.46, retentionPct: 71.2 });
    expect(m.get("xyz12345678")).toMatchObject({ shares: 0 });
    const report = seen.find((c) => c.url.includes("youtubeanalytics"))!;
    expect(report.auth).toBe("Bearer tok");
    expect(report.url).toContain("endDate=2026-12-04");
    expect(report.url).toContain("dimensions=video");
  });

  it("tells you to reconnect when Google refuses the refresh token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400)));
    await expect(readYouTubeOwnerStats()).rejects.toThrow(/setup-youtube-analytics/);
  });

  it("passes on an API error from the report", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.startsWith("https://oauth2.googleapis.com/token") ? json({ access_token: "tok" }) : json({ error: { message: "YouTube Analytics API has not been used in project" } }, 403))),
    );
    await expect(readYouTubeOwnerStats()).rejects.toThrow(/has not been used/);
  });
});

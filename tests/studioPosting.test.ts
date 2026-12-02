import { describe, expect, it } from "vitest";
import { byPostingOrder, isFullyPosted, postedKeys, postedLabel } from "@/shared/studio/posting";

const rec = (key: string, status: string, name = key) => ({ status, platform: { key, name } });

describe("where a video is posted", () => {
  it("is posted nowhere with no records, or only drafts and scheduled posts", () => {
    expect(postedKeys([])).toEqual([]);
    expect(postedKeys([rec("tiktok", "draft"), rec("instagram", "scheduled")])).toEqual([]);
    expect(postedLabel([rec("tiktok", "draft")])).toBe("");
  });

  it("lists the platforms with a published post, once each", () => {
    const r = [rec("youtube", "published", "YouTube Shorts"), rec("tiktok", "published", "TikTok"), rec("tiktok", "published", "TikTok"), rec("instagram", "failed")];
    expect(postedKeys(r)).toEqual(["youtube", "tiktok"]);
    expect(postedLabel(r)).toBe(" - posted: YouTube, TikTok");
  });

  it("is fully posted only at three platforms, so it leaves the dropdowns then", () => {
    const two = [rec("youtube", "published"), rec("tiktok", "published"), rec("instagram", "scheduled")];
    expect(isFullyPosted(two)).toBe(false);
    expect(isFullyPosted([...two.slice(0, 2), rec("instagram", "published")])).toBe(true);
    expect(isFullyPosted(undefined)).toBe(false);
  });

  it("orders platforms YouTube, TikTok, Instagram, Facebook", () => {
    const names = byPostingOrder([{ key: "facebook", name: "Facebook" }, { key: "instagram", name: "I" }, { key: "youtube", name: "Y" }, { key: "tiktok", name: "T" }]).map((p) => p.key);
    expect(names).toEqual(["youtube", "tiktok", "instagram", "facebook"]);
  });
});

import { parseSlot } from "@/server/studio/modules";

describe("sheet slots", () => {
  it("reads the sheet's 12 hour slots", () => {
    expect(parseSlot("9:00 AM")).toEqual([9, 0]);
    expect(parseSlot("2:00 PM")).toEqual([14, 0]);
    expect(parseSlot("7:00 PM")).toEqual([19, 0]);
    expect(parseSlot("12:30 AM")).toEqual([0, 30]);
    expect(parseSlot("19:00")).toEqual([19, 0]);
    expect(parseSlot("")).toEqual([9, 0]);
  });
});

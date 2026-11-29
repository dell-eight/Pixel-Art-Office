"use client";

import React, { useEffect, useState } from "react";
import type { PlatformPost, SocialPackage } from "@/shared/schemas";

export interface SocialCopyInspectorProps {
  jobId: string;
  initialSocial?: SocialPackage | null;
  videoDurationSec?: number;
}

const PLATFORMS = [
  { id: "tiktok", label: "TikTok", maxChars: 2200, maxTags: 8 },
  { id: "instagram", label: "Instagram Reels", maxChars: 2200, maxTags: 30 },
  { id: "youtube", label: "YouTube Shorts", maxChars: 5000, maxTags: 8, maxTitle: 100 },
  { id: "facebook", label: "Facebook Reels", maxChars: 5000, maxTags: 8 },
] as const;

export function SocialCopyInspector({
  jobId,
  initialSocial,
  videoDurationSec = 30,
}: SocialCopyInspectorProps) {
  const [social, setSocial] = useState<SocialPackage | null>(initialSocial ?? null);
  const [activePlatform, setActivePlatform] = useState<"tiktok" | "instagram" | "youtube" | "facebook">("tiktok");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cover picker state
  const [coverTime, setCoverTime] = useState(0);
  const [extractingCover, setExtractingCover] = useState(false);
  const [coverSuccess, setCoverSuccess] = useState(false);

  const fetchSocial = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/jobs/${jobId}/social`);
      if (res.ok) {
        const data = await res.json();
        setSocial(data.social);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialSocial) {
      setSocial(initialSocial);
    } else if (jobId) {
      void fetchSocial();
    }
  }, [jobId, initialSocial]);

  const currentPost: PlatformPost =
    social?.posts.find((p) => p.platform === activePlatform) ?? {
      platform: activePlatform,
      caption: "",
      hashtags: ["#shortform", "#reels", "#viral"],
      aiDisclosure: "Made with AI: visuals and voice are AI-generated.",
      aiLabelFlag: true,
    };

  const updateCurrentPost = (patch: Partial<PlatformPost>) => {
    if (!social) return;
    const nextPosts = social.posts.map((p) =>
      p.platform === activePlatform ? { ...p, ...patch } : p,
    );
    // If post didn't exist, append it
    if (!nextPosts.some((p) => p.platform === activePlatform)) {
      nextPosts.push({ ...currentPost, ...patch });
    }
    setSocial({ ...social, posts: nextPosts });
    setSaveSuccess(false);
  };

  const handleCopyPlatform = () => {
    const lines: string[] = [];
    if (currentPost.title) {
      lines.push(currentPost.title);
      lines.push("");
    }
    lines.push(currentPost.caption);
    lines.push("");
    if (currentPost.hashtags?.length) {
      lines.push(currentPost.hashtags.join(" "));
      lines.push("");
    }
    if (currentPost.pinnedComment) {
      lines.push(`Pinned: ${currentPost.pinnedComment}`);
      lines.push("");
    }
    if (currentPost.aiDisclosure) {
      lines.push(currentPost.aiDisclosure);
    }

    navigator.clipboard?.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveVersion = async () => {
    if (!social) return;
    try {
      setSaving(true);
      setError(null);
      const res = await fetch(`/api/jobs/${jobId}/social`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ social }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save social version");
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExtractCover = async () => {
    try {
      setExtractingCover(true);
      setCoverSuccess(false);
      const res = await fetch(`/api/jobs/${jobId}/cover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coverTimeSec: coverTime }),
      });
      if (!res.ok) throw new Error("Failed to extract cover");
      setCoverSuccess(true);
      setTimeout(() => setCoverSuccess(false), 3000);
    } catch (err) {
      setError(String(err));
    } finally {
      setExtractingCover(false);
    }
  };

  const platformMeta = PLATFORMS.find((p) => p.id === activePlatform) ?? PLATFORMS[0];
  const charCount = currentPost.caption.length;
  const tagCount = currentPost.hashtags?.length ?? 0;
  const isCharValid = charCount <= platformMeta.maxChars;
  const isTagValid = tagCount >= 3 && tagCount <= platformMeta.maxTags;

  return (
    <div className="space-y-4 font-mono text-label-xs">
      {/* Platform Selector Tabs */}
      <div className="flex border-b border-[#272a3b] gap-1 overflow-x-auto pb-1">
        {PLATFORMS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setActivePlatform(p.id)}
            className={`px-3 py-1 rounded-t text-[11px] font-bold uppercase transition-colors ${
              activePlatform === p.id
                ? "bg-surface-container border-b-2 border-primary text-primary"
                : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-lowest"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Post Editor Card */}
      <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded space-y-3">
        {/* Optional Title (for YouTube) */}
        {activePlatform === "youtube" && (
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[10px] text-on-surface-variant">
              <span>Shorts Title (Hook)</span>
              <span className={(currentPost.title?.length ?? 0) > 100 ? "text-error font-bold" : ""}>
                {currentPost.title?.length ?? 0} / 100
              </span>
            </div>
            <input
              type="text"
              value={currentPost.title ?? ""}
              onChange={(e) => updateCurrentPost({ title: e.target.value })}
              placeholder="Catchy hook title under 100 characters..."
              className="w-full px-2.5 py-1.5 bg-surface-container-low border border-[#272a3b] rounded text-on-surface text-[11px] focus:border-primary outline-none"
            />
          </div>
        )}

        {/* Caption */}
        <div className="space-y-1">
          <div className="flex justify-between items-center text-[10px] text-on-surface-variant">
            <span>Caption (Hook in 1st line)</span>
            <span className={!isCharValid ? "text-error font-bold" : ""}>
              {charCount} / {platformMeta.maxChars}
            </span>
          </div>
          <textarea
            rows={4}
            value={currentPost.caption}
            onChange={(e) => updateCurrentPost({ caption: e.target.value })}
            placeholder="Write compelling narration caption..."
            className="w-full p-2.5 bg-surface-container-low border border-[#272a3b] rounded text-on-surface text-[11px] focus:border-primary outline-none resize-y"
          />
        </div>

        {/* Hashtags */}
        <div className="space-y-1">
          <div className="flex justify-between items-center text-[10px] text-on-surface-variant">
            <span>Hashtags (3–8 required)</span>
            <span className={!isTagValid ? "text-error font-bold" : "text-secondary"}>
              {tagCount} tags {!isTagValid ? "(3–8 required)" : "✓"}
            </span>
          </div>
          <input
            type="text"
            value={currentPost.hashtags?.join(" ") ?? ""}
            onChange={(e) => {
              const tags = e.target.value
                .split(/\s+/)
                .filter(Boolean)
                .map((t) => (t.startsWith("#") ? t : `#${t}`));
              updateCurrentPost({ hashtags: tags });
            }}
            placeholder="#shorts #productivity #desksetup"
            className="w-full px-2.5 py-1.5 bg-surface-container-low border border-[#272a3b] rounded text-on-surface text-[11px] focus:border-primary outline-none"
          />
        </div>

        {/* Pinned Comment (Optional) */}
        <div className="space-y-1">
          <div className="text-[10px] text-on-surface-variant">
            Pinned Comment (Engagement Hook)
          </div>
          <input
            type="text"
            value={currentPost.pinnedComment ?? ""}
            onChange={(e) => updateCurrentPost({ pinnedComment: e.target.value })}
            placeholder="e.g. Which desk item would you add first? Let us know below 👇"
            className="w-full px-2.5 py-1.5 bg-surface-container-low border border-[#272a3b] rounded text-on-surface text-[11px] focus:border-primary outline-none"
          />
        </div>

        {/* Schedule Time (Planned Post Time) */}
        <div className="space-y-1">
          <div className="text-[10px] text-on-surface-variant">
            Planned Publish Time (Content Calendar)
          </div>
          <input
            type="datetime-local"
            value={currentPost.plannedPostTime ? currentPost.plannedPostTime.slice(0, 16) : ""}
            onChange={(e) => updateCurrentPost({ plannedPostTime: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
            className="w-full px-2.5 py-1.5 bg-surface-container-low border border-[#272a3b] rounded text-on-surface text-[11px] focus:border-primary outline-none"
          />
        </div>

        {/* AI Disclosure Badge */}
        <div className="p-2 bg-secondary/10 border border-secondary/30 rounded flex items-center justify-between text-[10px]">
          <div>
            <span className="text-secondary font-bold">AI LABEL ENFORCEMENT: </span>
            <span className="text-on-surface">{currentPost.aiDisclosure}</span>
          </div>
          <span className="px-1.5 py-0.5 bg-secondary/20 text-secondary rounded font-bold">
            ON (FLAGGED)
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={handleCopyPlatform}
            className="flex-1 py-1.5 px-3 bg-primary text-on-primary font-bold rounded text-[11px] hover:opacity-90 transition-opacity"
          >
            {copied ? "COPIED TO CLIPBOARD!" : `COPY ${activePlatform.toUpperCase()} POST`}
          </button>
          <button
            type="button"
            onClick={handleSaveVersion}
            disabled={saving}
            className="py-1.5 px-3 bg-surface-container border border-[#272a3b] rounded text-[11px] text-on-surface hover:border-primary transition-colors disabled:opacity-50"
          >
            {saving ? "SAVING..." : saveSuccess ? "SAVED V2!" : "SAVE AS NEW VERSION"}
          </button>
        </div>

        {error && (
          <div className="p-2 bg-error/10 border border-error/30 rounded text-error text-[10px]">
            {error}
          </div>
        )}
      </div>

      {/* Cover & Export Bundle Section */}
      <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded space-y-3">
        <div className="font-bold text-on-surface text-[11px]">COVER FRAME & EXPORT BUNDLE</div>

        {/* Cover Frame Picker */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-[10px] text-on-surface-variant">
            <span>Video Timeline Position (0s – {videoDurationSec.toFixed(1)}s)</span>
            <span className="text-primary font-bold">{coverTime.toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, videoDurationSec)}
            step={0.5}
            value={coverTime}
            onChange={(e) => setCoverTime(parseFloat(e.target.value))}
            className="w-full accent-primary"
          />
          <button
            type="button"
            onClick={handleExtractCover}
            disabled={extractingCover}
            className="w-full py-1 bg-surface-container border border-[#272a3b] rounded text-[10px] text-on-surface hover:border-primary disabled:opacity-50"
          >
            {extractingCover ? "EXTRACTING COVER.JPG..." : coverSuccess ? "COVER UPDATED (1080×1920)!" : "SET TIMELINE COVER FRAME"}
          </button>
        </div>

        {/* Download Zip Button */}
        <a
          href={`/api/jobs/${jobId}/export/zip`}
          download
          className="flex items-center justify-center gap-2 w-full py-2 bg-[#00a572] hover:bg-[#00a572]/90 text-black font-bold rounded text-[11px] transition-colors shadow"
        >
          <span>📦</span>
          <span>DOWNLOAD EXPORT BUNDLE (.ZIP)</span>
        </a>
        <div className="text-[9px] text-center text-on-surface-variant">
          Includes final.mp4, cover.jpg, captions.srt, and formatted txt files for all 4 platforms
        </div>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import type { SocialPackage } from "@/shared/schemas";

interface JobItem {
  id: string;
  title: string;
  state: string;
  createdAt: string;
}

interface ScheduledPostItem {
  jobId: string;
  jobTitle: string;
  platform: string;
  title?: string;
  caption: string;
  hashtags: string[];
  plannedPostTime?: string;
  state: string;
  /** Pocket Engineer episode info (posting is manual in Meta Planner) */
  pe?: { episodeNumber: number; machine: string; postedAt?: string; aiLabelReminder: string };
}

export function ContentCalendarView() {
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterPlatform, setFilterPlatform] = useState<string>("all");

  useEffect(() => {
    async function loadCalendar() {
      try {
        setLoading(true);
        const res = await fetch("/api/jobs");
        if (!res.ok) return;
        const data = await res.json();
        const jobs: JobItem[] = data.jobs || [];

        const items: ScheduledPostItem[] = [];

        // Fetch social packages for each job
        await Promise.all(
          jobs.slice(0, 15).map(async (job) => {
            try {
              const peRes = await fetch(`/api/jobs/${job.id}/pe/post`).catch(() => null);
              const pe = peRes && peRes.ok ? (await peRes.json()).post : null;
              const socRes = await fetch(`/api/jobs/${job.id}/social`);
              if (socRes.ok) {
                const socData = await socRes.json();
                const pkg: SocialPackage = socData.social;
                for (const post of pkg.posts) {
                  items.push({
                    jobId: job.id,
                    jobTitle: job.title,
                    platform: post.platform,
                    title: post.title,
                    caption: post.caption,
                    hashtags: post.hashtags || [],
                    plannedPostTime: post.plannedPostTime ?? undefined,
                    state: job.state,
                    ...(pe ? { pe: { episodeNumber: pe.episodeNumber, machine: pe.machine, postedAt: pe.postedAt, aiLabelReminder: pe.aiLabelReminder } } : {}),
                  });
                }
              }
            } catch {
              // Ignore jobs without social package
            }
          }),
        );

        // Sort items by plannedPostTime (or createdAt)
        items.sort((a, b) => {
          if (a.plannedPostTime && b.plannedPostTime) {
            return new Date(a.plannedPostTime).getTime() - new Date(b.plannedPostTime).getTime();
          }
          if (a.plannedPostTime) return -1;
          if (b.plannedPostTime) return 1;
          return 0;
        });

        setScheduledPosts(items);
      } catch (err) {
        console.error("Failed to load content calendar:", err);
      } finally {
        setLoading(false);
      }
    }

    void loadCalendar();
  }, []);

  const markPosted = async (jobId: string, posted: boolean) => {
    const res = await fetch(`/api/jobs/${jobId}/pe/post`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mark-posted", posted }) });
    if (!res.ok) return;
    const { post } = await res.json();
    setScheduledPosts((prev) => prev.map((p) => (p.jobId === jobId && p.pe ? { ...p, pe: { ...p.pe, postedAt: post.postedAt } } : p)));
  };

  const filteredPosts = scheduledPosts.filter(
    (p) => filterPlatform === "all" || p.platform === filterPlatform,
  );

  return (
    <div
      data-testid="content-calendar-view"
      className="flex flex-col gap-6 w-full p-2 sm:p-4 pb-16 font-mono text-label-xs bg-[#11131e] rounded-lg border border-[#272a3b]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#272a3b] pb-4">
        <div>
          <h1 className="text-xl font-bold text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">calendar_month</span>
            CONTENT CALENDAR & SCHEDULE
          </h1>
          <p className="text-on-surface-variant text-label-sm mt-0.5">
            Cross-platform reel release schedule and planned publication times.
          </p>
        </div>

        {/* Platform filter */}
        <div className="flex items-center gap-1.5 bg-surface-container-lowest p-1 rounded border border-[#272a3b]">
          {["all", "tiktok", "instagram", "youtube", "facebook"].map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => setFilterPlatform(plat)}
              className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase transition-colors ${
                filterPlatform === plat
                  ? "bg-primary text-on-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {plat}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-on-surface-variant">
          Loading scheduled releases...
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="p-12 text-center bg-surface-container-lowest border border-[#272a3b] rounded space-y-3">
          <div className="material-symbols-outlined text-4xl text-outline">event_available</div>
          <div className="text-on-surface font-bold text-label-md">No Scheduled Reels Yet</div>
          <p className="text-on-surface-variant max-w-md mx-auto text-[11px]">
            When Sol finishes generating social copy for an approved reel, set a Planned Publish Time in
            Sol's OUTPUT tab to organize your publishing pipeline.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPosts.map((item, idx) => (
            <div
              key={`${item.jobId}-${item.platform}-${idx}`}
              className="p-4 bg-surface-container-lowest border border-[#272a3b] rounded space-y-3 hover:border-primary transition-colors flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 bg-primary/20 text-primary border border-primary/40 rounded text-[10px] font-bold uppercase">
                    {item.platform}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant">
                    {item.state}
                  </span>
                </div>

                {item.pe && (
                  <div className="flex items-center justify-between text-[10px]" data-testid="pe-calendar-badge">
                    <span className="text-primary font-bold">Episode {item.pe.episodeNumber} · {item.pe.machine}</span>
                    <span className={item.pe.postedAt ? "text-secondary" : "text-tertiary"}>{item.pe.postedAt ? "POSTED" : "TO POST"}</span>
                  </div>
                )}
                <div className="font-bold text-on-surface text-[12px] line-clamp-1">
                  {item.title || item.jobTitle}
                </div>

                <div className="text-[11px] text-on-surface-variant line-clamp-3">
                  {item.caption}
                </div>

                {item.hashtags.length > 0 && (
                  <div className="text-[10px] text-secondary line-clamp-1">
                    {item.hashtags.join(" ")}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[#272a3b] flex items-center justify-between text-[10px]">
                <div className="text-on-surface-variant flex items-center gap-1">
                  <span className="material-symbols-outlined text-[14px]">schedule</span>
                  <span>
                    {item.plannedPostTime
                      ? new Date(item.plannedPostTime).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: item.pe ? "Asia/Manila" : undefined,
                        })
                      : "Unscheduled"}{item.pe && item.plannedPostTime ? " (Manila)" : ""}
                  </span>
                </div>

                {item.pe && item.platform === "facebook" && (
                  <button type="button" onClick={() => void markPosted(item.jobId, !item.pe?.postedAt)} className="px-2 py-1 border border-[#272a3b] rounded text-[10px] hover:border-primary" data-testid="pe-mark-posted">
                    {item.pe.postedAt ? "UNMARK" : "MARK POSTED"}
                  </button>
                )}
                <a
                  href={`/api/jobs/${item.jobId}/export/zip`}
                  download
                  className="px-2 py-1 bg-surface-container hover:bg-surface-container-high border border-[#272a3b] rounded text-primary hover:border-primary transition-colors"
                >
                  ZIP
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

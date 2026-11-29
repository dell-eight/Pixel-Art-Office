"use client";

import React, { useEffect, useRef, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import type { ShotItem, ShotPlan } from "@/shared/schemas";

export interface VideoClipItem {
  id: string;
  beat?: number;
  index?: number;
  seconds?: number;
  durationSec?: number;
  costUsd?: number;
  cached?: boolean;
}

export interface KeyframePreviewItem {
  id: string;
  index: number;
}

export interface VideoAssemblyInspectorProps {
  jobId: string;
  draftVideoId?: string;
  finalVideoId?: string;
  posterId?: string;
  reelId?: string;
  clips?: VideoClipItem[];
  keyframes?: KeyframePreviewItem[];
  fxUsdPhp?: number;
  onRefreshJob?: () => Promise<void> | void;
}

export function VideoAssemblyInspector({
  jobId,
  draftVideoId,
  finalVideoId,
  posterId,
  reelId,
  clips = [],
  keyframes = [],
  fxUsdPhp = 58,
  onRefreshJob,
}: VideoAssemblyInspectorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoMode, setVideoMode] = useState<"final" | "draft">("final");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);

  // Shot plan state
  const [shotPlan, setShotPlan] = useState<ShotPlan | null>(null);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  // Reroll state
  const [rerollingShot, setRerollingShot] = useState<number | null>(null);
  const [rerollError, setRerollError] = useState<string | null>(null);

  // Active video source
  const effectiveFinalId = finalVideoId || reelId;
  const activeVideoSrc =
    videoMode === "final"
      ? effectiveFinalId
        ? `/api/artifacts/${effectiveFinalId}`
        : null
      : draftVideoId
        ? `/api/artifacts/${draftVideoId}`
        : effectiveFinalId
          ? `/api/artifacts/${effectiveFinalId}`
          : null;

  // Load shot plan
  useEffect(() => {
    let cancelled = false;
    async function loadPlan() {
      if (!jobId) return;
      setLoadingPlan(true);
      setPlanError(null);
      try {
        const res = await fetch(`/api/jobs/${jobId}/shot-plan`);
        const data = await res.json();
        if (!cancelled && data.ok && data.shotPlan) {
          setShotPlan(data.shotPlan);
        }
      } catch (e) {
        if (!cancelled) setPlanError("Failed to load shot plan");
      } finally {
        if (!cancelled) setLoadingPlan(false);
      }
    }
    void loadPlan();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    setCurrentTime(videoRef.current.currentTime);
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      void videoRef.current.play();
      setIsPlaying(true);
    }
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    videoRef.current.muted = !videoRef.current.muted;
    setIsMuted(videoRef.current.muted);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const handleShotChange = (
    index: number,
    field: keyof ShotItem,
    val: string | number,
  ) => {
    if (!shotPlan) return;
    const newShots = [...shotPlan.shots];
    const target = { ...newShots[index], [field]: val };
    newShots[index] = target as ShotItem;
    const newTotal = newShots.reduce((acc, s) => acc + (Number(s.durationSec) || 0), 0);
    setShotPlan({
      ...shotPlan,
      shots: newShots,
      totalDurationSec: Math.round(newTotal * 100) / 100,
    });
  };

  const handleSavePlan = async () => {
    if (!shotPlan || !jobId) return;
    setSavingPlan(true);
    setSaveSuccess(false);
    setPlanError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/shot-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shotPlan }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to save shot plan");
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      if (onRefreshJob) await onRefreshJob();
    } catch (e) {
      setPlanError(e instanceof Error ? e.message : "Error saving shot plan");
    } finally {
      setSavingPlan(false);
    }
  };

  const handleRerollShot = async (shotIndex: number) => {
    if (!jobId || rerollingShot !== null) return;
    setRerollingShot(shotIndex);
    setRerollError(null);
    try {
      const targetShot = shotPlan?.shots.find((s) => s.index === shotIndex);
      const res = await fetch(`/api/jobs/${jobId}/shot-reroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shotIndex,
          motionPrompt: targetShot?.motionPrompt,
          cameraMove: targetShot?.cameraMove,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Reroll failed");
      }
      if (onRefreshJob) await onRefreshJob();
      // Reload video
      if (videoRef.current) {
        videoRef.current.load();
      }
    } catch (e) {
      setRerollError(e instanceof Error ? e.message : "Failed to reroll shot");
    } finally {
      setRerollingShot(null);
    }
  };

  const formatSec = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${mins}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <div className="space-y-4 font-mono text-xs text-on-surface">
      {/* Top Controls: Mode Switcher & Duration */}
      <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-primary font-bold tracking-wider uppercase text-[11px]">
              🎬 Video Master (9:16)
            </span>
            {duration > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary text-[10px] font-bold">
                {duration.toFixed(1)}s
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 bg-surface-container-lowest p-0.5 rounded border border-[#272a3b]">
            <button
              onClick={() => setVideoMode("final")}
              className={`px-2 py-0.5 text-[10px] font-bold rounded transition-colors ${
                videoMode === "final"
                  ? "bg-primary text-surface font-extrabold"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              FINAL (CAPTIONS)
            </button>
            <button
              onClick={() => setVideoMode("draft")}
              className={`px-2 py-0.5 text-[10px] font-bold rounded transition-colors ${
                videoMode === "draft"
                  ? "bg-primary text-surface font-extrabold"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              DRAFT (RAW)
            </button>
          </div>
        </div>

        {/* 9:16 Video Player Container */}
        <div className="relative aspect-[9/16] max-w-[210px] mx-auto bg-black rounded-lg overflow-hidden border border-[#272a3b] shadow-2xl flex items-center justify-center group">
          {activeVideoSrc ? (
            <video
              ref={videoRef}
              src={activeVideoSrc}
              poster={posterId ? `/api/artifacts/${posterId}` : undefined}
              playsInline
              loop
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={() => {
                if (videoRef.current) setDuration(videoRef.current.duration);
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="p-4 text-center text-on-surface-variant text-[11px] space-y-2">
              <div className="text-2xl opacity-40">🎞️</div>
              <div>Video rendering or pending assembly...</div>
            </div>
          )}

          {/* AI Disclosure Badge (always displayed in upper right corner) */}
          <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/75 border border-white/20 rounded text-[9px] font-bold text-white tracking-wider pointer-events-none backdrop-blur-xs flex items-center gap-1 shadow-md">
            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
            AI GENERATED
          </div>

          {/* Player Overlay Controls */}
          {activeVideoSrc && (
            <div className="absolute bottom-0 inset-x-0 p-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex flex-col gap-1.5 opacity-90 group-hover:opacity-100 transition-opacity">
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.05}
                value={currentTime}
                onChange={handleSeek}
                className="w-full h-1 bg-surface-container rounded cursor-pointer accent-primary"
              />
              <div className="flex items-center justify-between text-[10px] text-white">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={togglePlay}
                    className="p-1 hover:text-primary transition-colors font-bold"
                  >
                    {isPlaying ? "❚❚" : "▶"}
                  </button>
                  <button
                    onClick={toggleMute}
                    className="p-1 hover:text-primary transition-colors font-bold text-[9px]"
                  >
                    {isMuted ? "🔇" : "🔊"}
                  </button>
                  <span>
                    {formatSec(currentTime)} / {formatSec(duration)}
                  </span>
                </div>
                <span className="text-[9px] text-white/70 uppercase">
                  {videoMode}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Per-Shot Timeline Strip */}
      <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
        <div className="flex items-center justify-between text-label-xs">
          <span className="text-outline uppercase">Shot Timeline Strip</span>
          <span className="text-secondary font-bold">
            {shotPlan?.shots.length ?? clips.length} Shots
          </span>
        </div>

        {rerollError && (
          <div className="p-2 bg-error/15 border border-error/30 text-error text-[10px] rounded">
            {rerollError}
          </div>
        )}

        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
          {(shotPlan?.shots ?? []).map((shot, idx) => {
            const clip = clips.find((c) => (c.index ?? c.beat) === shot.index);
            const kfA = keyframes.find((k) => k.index === shot.firstKeyframeIndex);
            const isRerolling = rerollingShot === shot.index;

            return (
              <div
                key={shot.index}
                className="shrink-0 w-32 p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1.5 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-primary font-bold">Shot #{shot.index + 1}</span>
                  <span className="text-secondary">{shot.durationSec}s</span>
                </div>

                {/* Keyframe preview thumbnail */}
                <div className="w-full aspect-[9/16] max-h-24 bg-black/60 rounded overflow-hidden relative border border-[#272a3b]">
                  {kfA ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/artifacts/${kfA.id}`}
                      alt={`K${shot.firstKeyframeIndex}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[9px] text-on-surface-variant">
                      K{shot.firstKeyframeIndex}
                    </div>
                  )}
                  <div className="absolute bottom-0 inset-x-0 bg-black/75 px-1 py-0.5 text-[8px] text-white flex justify-between">
                    <span>{shot.cameraMove}</span>
                    <span>{shot.transition}</span>
                  </div>
                </div>

                <div className="text-[9px] text-on-surface-variant line-clamp-2" title={shot.motionPrompt}>
                  {shot.motionPrompt}
                </div>

                <MechanicalButton
                  size="sm"
                  variant="secondary"
                  icon="refresh"
                  disabled={isRerolling}
                  onClick={() => handleRerollShot(shot.index)}
                  className="w-full text-[9px]"
                >
                  {isRerolling ? "RENDERING..." : "REROLL SHOT"}
                </MechanicalButton>
              </div>
            );
          })}
        </div>
      </div>

      {/* ShotPlan Editor Table */}
      <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-label-xs text-outline uppercase">
              Kai&apos;s Shot Plan ({shotPlan?.shots.length ?? 0} shots)
            </span>
            {shotPlan?.totalDurationSec && (
              <span className="text-secondary text-[10px] font-bold">
                Total: {shotPlan.totalDurationSec}s
              </span>
            )}
          </div>
          <MechanicalButton
            size="sm"
            variant="primary"
            icon="save"
            disabled={savingPlan || !shotPlan}
            onClick={handleSavePlan}
          >
            {savingPlan ? "SAVING..." : "SAVE AS NEW VERSION"}
          </MechanicalButton>
        </div>

        {saveSuccess && (
          <div className="p-2 bg-secondary/15 border border-secondary/40 text-secondary text-[11px] rounded flex items-center gap-2">
            <span>✓</span>
            <span>Shot plan saved as new version! Re-run assembly or reroll shots to apply.</span>
          </div>
        )}

        {planError && (
          <div className="p-2 bg-error/15 border border-error/30 text-error text-[11px] rounded">
            {planError}
          </div>
        )}

        {loadingPlan ? (
          <div className="p-4 text-center text-on-surface-variant">Loading shot plan...</div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {shotPlan?.shots.map((shot, idx) => (
              <div
                key={shot.index}
                className="p-2.5 bg-surface-container-lowest border border-[#272a3b] rounded space-y-2 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-primary flex items-center gap-1.5">
                    <span>Shot #{shot.index + 1}</span>
                    <span className="text-[10px] text-on-surface-variant font-normal">
                      (K{shot.firstKeyframeIndex} → K{shot.lastKeyframeIndex})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] text-on-surface-variant flex items-center gap-1">
                      Dur:
                      <input
                        type="number"
                        step={0.1}
                        min={1}
                        max={15}
                        value={shot.durationSec}
                        onChange={(e) =>
                          handleShotChange(idx, "durationSec", parseFloat(e.target.value) || 1)
                        }
                        className="w-14 px-1 py-0.5 bg-surface-container border border-[#272a3b] rounded text-on-surface text-[10px]"
                      />
                      s
                    </label>
                    <select
                      value={shot.cameraMove}
                      onChange={(e) => handleShotChange(idx, "cameraMove", e.target.value)}
                      className="px-1.5 py-0.5 bg-surface-container border border-[#272a3b] rounded text-on-surface text-[10px]"
                    >
                      <option value="push-in">push-in</option>
                      <option value="pan">pan</option>
                      <option value="orbit">orbit</option>
                      <option value="static">static</option>
                    </select>
                    <select
                      value={shot.transition}
                      onChange={(e) => handleShotChange(idx, "transition", e.target.value)}
                      className="px-1.5 py-0.5 bg-surface-container border border-[#272a3b] rounded text-on-surface text-[10px]"
                    >
                      <option value="cut">cut</option>
                      <option value="crossfade">crossfade</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] text-outline block mb-0.5">Motion Prompt:</label>
                  <input
                    type="text"
                    value={shot.motionPrompt}
                    onChange={(e) => handleShotChange(idx, "motionPrompt", e.target.value)}
                    className="w-full px-2 py-1 bg-surface-container border border-[#272a3b] rounded text-on-surface text-[11px] focus:outline-hidden focus:border-primary"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-Shot Cost Breakdown (Vidu vs Veo) */}
      {clips.length > 0 && (
        <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
          <div className="flex items-center justify-between text-label-xs">
            <span className="text-outline uppercase">Per-Shot Video Cost Breakdown (est.)</span>
            <span className="text-primary font-bold">{clips.length} shots rendered</span>
          </div>
          <div className="space-y-1.5">
            {clips.map((clip, idx) => {
              const usd = clip.costUsd ?? (clip.cached ? 0 : 0.4);
              const php = Math.round(usd * fxUsdPhp * 100) / 100;
              return (
                <div
                  key={clip.id}
                  className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-on-surface flex items-center gap-1.5">
                      <span>Shot #{(clip.index ?? clip.beat ?? idx) + 1}</span>
                      {(clip.durationSec ?? clip.seconds) && (
                        <span className="text-secondary text-[10px]">
                          ({clip.durationSec ?? clip.seconds}s)
                        </span>
                      )}
                      {clip.cached && (
                        <span className="px-1 rounded bg-secondary/20 text-secondary text-[9px]">
                          CACHED
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-primary">
                      {clip.cached ? "₱0.00 est." : `₱${php.toFixed(2)} est.`}
                    </div>
                    <div className="text-[10px] text-on-surface-variant">
                      ${usd.toFixed(4)} USD
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

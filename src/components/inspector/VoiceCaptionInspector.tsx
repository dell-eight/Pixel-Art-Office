"use client";

import React, { useEffect, useRef, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import type { CaptionChunk } from "@/server/pipeline/captions";

export interface VoiceTakeItem {
  id: string;
  beat?: number;
  durationSec?: number;
  costUsd?: number;
  cached?: boolean;
}

export interface VoiceCaptionInspectorProps {
  jobId: string;
  voiceoverArtifactId?: string;
  voiceTakes?: VoiceTakeItem[];
  fxUsdPhp?: number;
  onRefreshJob?: () => Promise<void> | void;
}

export function VoiceCaptionInspector({
  jobId,
  voiceoverArtifactId,
  voiceTakes = [],
  fxUsdPhp = 58,
  onRefreshJob,
}: VoiceCaptionInspectorProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Captions state
  const [chunks, setChunks] = useState<CaptionChunk[]>([]);
  const [activeVoiceId, setActiveVoiceId] = useState<string | null>(null);
  const [activeChunk, setActiveChunk] = useState<CaptionChunk | null>(null);
  const [activeWord, setActiveWord] = useState<string | null>(null);
  const [loadingCaptions, setLoadingCaptions] = useState(false);
  const [savingCaptions, setSavingCaptions] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Reroll state
  const [rerollingBeat, setRerollingBeat] = useState<number | null>(null);

  // Load captions for this job
  useEffect(() => {
    let cancelled = false;
    async function loadCaptions() {
      if (!jobId) return;
      setLoadingCaptions(true);
      try {
        const res = await fetch(`/api/jobs/${jobId}/captions`);
        const data = await res.json();
        if (!cancelled && data.ok) {
          if (Array.isArray(data.chunks)) {
            setChunks(data.chunks);
          }
          if (data.voiceId) {
            setActiveVoiceId(data.voiceId);
          }
        }
      } catch {
        // non-fatal
      } finally {
        if (!cancelled) setLoadingCaptions(false);
      }
    }
    void loadCaptions();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  // Sync active chunk and active word during audio playback
  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    const t = audioRef.current.currentTime;
    setCurrentTime(t);

    const chunk = chunks.find((c) => t >= c.start && t <= c.end) ?? null;
    setActiveChunk(chunk);

    if (chunk?.words && chunk.words.length > 0) {
      const w = chunk.words.find((word) => t >= word.start && t <= word.end);
      setActiveWord(w ? w.word : null);
    } else {
      setActiveWord(null);
    }
  };

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      void audioRef.current.play();
      setIsPlaying(true);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const handleChunkTextChange = (id: number, text: string) => {
    setChunks((prev) =>
      prev.map((c) => (c.id === id ? { ...c, text } : c)),
    );
  };

  const handleChunkStartChange = (id: number, startStr: string) => {
    const start = parseFloat(startStr);
    if (!isNaN(start)) {
      setChunks((prev) =>
        prev.map((c) => (c.id === id ? { ...c, start } : c)),
      );
    }
  };

  const handleChunkEndChange = (id: number, endStr: string) => {
    const end = parseFloat(endStr);
    if (!isNaN(end)) {
      setChunks((prev) =>
        prev.map((c) => (c.id === id ? { ...c, end } : c)),
      );
    }
  };

  const handleSaveCaptions = async () => {
    if (savingCaptions || chunks.length === 0) return;
    setSavingCaptions(true);
    setSaveSuccess(false);
    try {
      const res = await fetch(`/api/jobs/${jobId}/captions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chunks }),
      });
      const data = await res.json();
      if (data.ok) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
        await onRefreshJob?.();
      }
    } catch {
      // non-fatal
    } finally {
      setSavingCaptions(false);
    }
  };

  const handleRerollBeat = async (beatIndex: number) => {
    if (rerollingBeat !== null) return;
    setRerollingBeat(beatIndex);
    try {
      const res = await fetch(`/api/jobs/${jobId}/voice-reroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ beatIndex }),
      });
      const data = await res.json();
      if (data.ok) {
        if (Array.isArray(data.chunks)) {
          setChunks(data.chunks);
        }
        await onRefreshJob?.();
      }
    } catch {
      // non-fatal
    } finally {
      setRerollingBeat(null);
    }
  };

  const formatSec = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const ms = Math.floor((s % 1) * 10);
    return `${m}:${String(sec).padStart(2, "0")}.${ms}`;
  };

  const masterAudioSrc = voiceoverArtifactId
    ? `/api/artifacts/${voiceoverArtifactId}`
    : voiceTakes.length > 0
      ? `/api/artifacts/${voiceTakes[0].id}`
      : undefined;

  return (
    <div className="space-y-4 font-mono text-label-xs">
      {/* 1. Master Voiceover Player */}
      <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-bold text-primary flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              MASTER VOICEOVER (44.1kHz · -16 LUFS)
            </span>
            {activeVoiceId && (
              <span className="px-1.5 py-0.5 rounded bg-surface-container-high border border-[#272a3b] text-outline text-[10px]">
                VOICE: {activeVoiceId}
              </span>
            )}
          </div>
          <span className="text-secondary font-bold">
            {formatSec(currentTime)} / {formatSec(duration || 0)}
          </span>
        </div>

        {masterAudioSrc ? (
          <>
            <audio
              ref={audioRef}
              src={masterAudioSrc}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={() => {
                if (audioRef.current) setDuration(audioRef.current.duration);
              }}
              onEnded={() => setIsPlaying(false)}
            />

            {/* Custom scrubber & transport */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="w-7 h-7 rounded bg-primary text-on-primary font-bold flex items-center justify-center hover:opacity-90 active:scale-95"
              >
                {isPlaying ? "❚❚" : "▶"}
              </button>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.05}
                value={currentTime}
                onChange={handleSeek}
                className="flex-1 accent-primary cursor-pointer h-1.5 bg-surface-container rounded"
              />
            </div>
          </>
        ) : (
          <div className="text-outline text-[11px] py-2 text-center">
            Audio not yet assembled. Awaiting VOICING stage completion.
          </div>
        )}
      </div>

      {/* 2. Live Synchronized Hormozi Caption Preview */}
      <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-outline uppercase font-bold">LIVE CAPTION PREVIEW (SAFE-AREA)</span>
          <span className="text-[10px] text-secondary">
            {activeChunk ? `Chunk #${activeChunk.id}` : "Idle"}
          </span>
        </div>

        <div className="h-28 bg-black rounded border border-[#272a3b] relative overflow-hidden flex flex-col justify-end p-3">
          {/* Safe-area guideline */}
          <div className="absolute inset-x-2 top-2 bottom-3 border border-dashed border-[#272a3b]/40 pointer-events-none rounded" />

          {/* Centered lower-third Hormozi animated subtitle */}
          <div className="z-10 text-center px-2 py-1">
            {activeChunk ? (
              <div className="font-extrabold text-sm tracking-wide uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
                {activeChunk.words && activeChunk.words.length > 0 ? (
                  activeChunk.words.map((w, idx) => {
                    const isWordActive =
                      activeWord !== null
                        ? w.word.toLowerCase() === activeWord.toLowerCase()
                        : idx === 0;
                    return (
                      <span
                        key={idx}
                        className={`inline-block mx-0.5 transition-colors duration-75 ${
                          isWordActive
                            ? "text-[#4edea3] scale-105"
                            : "text-white"
                        }`}
                      >
                        {w.word}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-[#4edea3]">{activeChunk.text}</span>
                )}
              </div>
            ) : (
              <div className="text-outline/60 text-[10px] italic">
                {isPlaying ? "..." : "Play voiceover above to preview synchronized captions"}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Editable Captions Table */}
      <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-on-surface font-bold block">EDITABLE CAPTIONS TABLE</span>
            <span className="text-outline text-[10px]">
              {chunks.length} chunks · Hormozi 1–3 word groups (≤18 chars)
            </span>
          </div>
          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="px-1.5 py-0.5 rounded bg-secondary/20 text-secondary text-[10px] font-bold">
                SAVED!
              </span>
            )}
            <MechanicalButton
              size="sm"
              variant="secondary"
              disabled={savingCaptions || chunks.length === 0}
              onClick={handleSaveCaptions}
            >
              {savingCaptions ? "SAVING..." : "SAVE AS NEW VERSION"}
            </MechanicalButton>
          </div>
        </div>

        {loadingCaptions ? (
          <div className="text-outline text-center py-4 text-[11px]">Loading captions...</div>
        ) : chunks.length === 0 ? (
          <div className="text-outline text-center py-4 text-[11px]">
            No caption chunks generated yet.
          </div>
        ) : (
          <div className="max-h-56 overflow-y-auto border border-[#272a3b] rounded">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-surface-container-high text-outline uppercase text-[9px] sticky top-0">
                <tr>
                  <th className="p-1.5 w-8">#</th>
                  <th className="p-1.5 w-16">Start</th>
                  <th className="p-1.5 w-16">End</th>
                  <th className="p-1.5">Caption Text</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#272a3b] bg-surface-container-lowest">
                {chunks.map((c) => {
                  const isCurrent = activeChunk?.id === c.id;
                  return (
                    <tr
                      key={c.id}
                      className={isCurrent ? "bg-primary-container/15" : undefined}
                    >
                      <td className="p-1.5 text-outline text-[10px]">{c.id}</td>
                      <td className="p-1">
                        <input
                          type="number"
                          step={0.1}
                          value={c.start}
                          onChange={(e) => handleChunkStartChange(c.id, e.target.value)}
                          className="w-14 px-1 py-0.5 bg-surface-container border border-[#272a3b] rounded text-[10px] text-on-surface"
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="number"
                          step={0.1}
                          value={c.end}
                          onChange={(e) => handleChunkEndChange(c.id, e.target.value)}
                          className="w-14 px-1 py-0.5 bg-surface-container border border-[#272a3b] rounded text-[10px] text-on-surface"
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="text"
                          value={c.text}
                          onChange={(e) => handleChunkTextChange(c.id, e.target.value)}
                          className="w-full px-1.5 py-0.5 bg-surface-container border border-[#272a3b] rounded text-[10px] text-on-surface font-bold uppercase"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4. Beat Takes List & Single-Line Reroll */}
      {voiceTakes.length > 0 && (
        <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-outline uppercase font-bold text-[10px]">
              BEAT VOICE TAKES ({voiceTakes.length} TAKES)
            </span>
            <span className="text-outline text-[9px]">Single-line reroll enabled</span>
          </div>

          <div className="space-y-1.5">
            {voiceTakes.map((v, idx) => {
              const beatNum = (v.beat ?? idx) + 1;
              const isRerolling = rerollingBeat === (v.beat ?? idx);
              return (
                <div
                  key={v.id}
                  className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-primary font-bold text-[11px]">
                      Beat {beatNum}
                    </span>
                    {v.durationSec && (
                      <span className="text-secondary text-[10px]">
                        {v.durationSec}s
                      </span>
                    )}
                    {v.cached && (
                      <span className="px-1 py-0.2 rounded bg-secondary/15 text-secondary text-[9px]">
                        CACHED
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <audio
                      controls
                      preload="none"
                      src={`/api/artifacts/${v.id}`}
                      className="h-6 w-40"
                    />
                    <button
                      type="button"
                      disabled={isRerolling}
                      onClick={() => handleRerollBeat(v.beat ?? idx)}
                      className="px-2 py-1 rounded bg-surface-container-high border border-[#272a3b] hover:border-primary text-[10px] text-on-surface font-bold disabled:opacity-50"
                    >
                      {isRerolling ? "REROLLING..." : "REROLL"}
                    </button>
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

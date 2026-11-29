"use client";

import React, { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import { SteppedCard } from "@/components/ui/SteppedCard";

export interface SettingsViewProps {
  mockMode: boolean;
  budgetCapPhp: number;
  fxUsdPhp: number;
  fxLastUpdated?: string;
  enforceDraftAt80?: boolean;
  perReelSoftCapPhp?: number;
  maxReelsInFlight?: number;
  auditLog?: Array<{
    id: string;
    oldCapPhp: number;
    newCapPhp: number;
    timestamp: string;
    reason?: string;
  }>;
  keys: {
    gemini: boolean;
    elevenlabs: boolean;
    vidu: boolean;
    openai: boolean;
    kling: boolean;
  };
  activeVoiceId?: string;
  burnAiBadge?: boolean;
  cameraMotion?: "reference" | "off" | "subtle" | "dynamic";
  onRefreshBudget?: () => Promise<void> | void;
}

interface TestKeyframeResult {
  id: string;
  imageUrl: string;
  mockMode: boolean;
  provider: string;
  model: string;
  width: number;
  height: number;
  cached: boolean;
  costUsd: number;
  costPhp: number;
  estLiveUsd: number;
  estLivePhp: number;
  latencyMs: number;
}

interface TestVoiceResult {
  id: string;
  audioUrl: string;
  mockMode: boolean;
  provider: string;
  model: string;
  durationSec: number;
  words: Array<{ word: string; start: number; end: number }>;
  cached: boolean;
  costUsd: number;
  costPhp: number;
  estLiveUsd: number;
  estLivePhp: number;
  latencyMs: number;
}

interface TestShotResult {
  id: string;
  videoUrl: string;
  mockMode: boolean;
  provider: string;
  model: string;
  durationSec: number;
  cached: boolean;
  costUsd: number;
  costPhp: number;
  estLiveUsd: number;
  estLivePhp: number;
  latencyMs: number;
}

export function SettingsView({
  mockMode,
  budgetCapPhp,
  fxUsdPhp,
  fxLastUpdated = "2026-11-20",
  enforceDraftAt80 = true,
  perReelSoftCapPhp = 200,
  maxReelsInFlight = 1,
  auditLog = [],
  keys,
  activeVoiceId,
  burnAiBadge = false,
  cameraMotion = "reference",
  onRefreshBudget,
}: SettingsViewProps) {
  const [capVal, setCapVal] = useState(String(budgetCapPhp));
  const [fxVal, setFxVal] = useState(String(fxUsdPhp));
  const [draftToggle, setDraftToggle] = useState(enforceDraftAt80);
  const [softCapVal, setSoftCapVal] = useState(String(perReelSoftCapPhp));
  const [maxReelsVal, setMaxReelsVal] = useState(String(maxReelsInFlight));
  const [burnAiBadgeVal, setBurnAiBadgeVal] = useState(burnAiBadge);
  const [cameraMotionVal, setCameraMotionVal] = useState<"reference" | "off" | "subtle" | "dynamic">(
    cameraMotion || "reference",
  );
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [auditList, setAuditList] = useState(auditLog);

  // Voice tuning metrics
  const [stabilityVal, setStabilityVal] = useState(0.5);
  const [styleVal, setStyleVal] = useState(0.05);
  const [speedVal, setSpeedVal] = useState(1.0);
  const [savingVoice, setSavingVoice] = useState(false);
  const [voiceSaveStatus, setVoiceSaveStatus] = useState<string | null>(null);

  // Storage metrics
  const [storageData, setStorageData] = useState<{
    formattedSize: string;
    totalFiles: number;
    totalReels: number;
    totalCachedRuns: number;
    totalArtifacts: number;
  } | null>(null);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [showClearCacheConfirm, setShowClearCacheConfirm] = useState(false);
  const [cacheClearMsg, setCacheClearMsg] = useState<string | null>(null);

  const fetchStorage = async () => {
    try {
      const res = await fetch("/api/settings/storage");
      if (res.ok) {
        const data = await res.json();
        setStorageData(data);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchStorage();
    fetch("/api/settings")
      .then((res) => res.json())
      .then((data) => {
        if (data.voiceSettings) {
          if (typeof data.voiceSettings.stability === "number") setStabilityVal(data.voiceSettings.stability);
          if (typeof data.voiceSettings.style === "number") setStyleVal(data.voiceSettings.style);
          if (typeof data.voiceSettings.speed === "number") setSpeedVal(data.voiceSettings.speed);
        }
        if (data.cameraMotion) {
          setCameraMotionVal(data.cameraMotion);
        }
      })
      .catch(() => {});
  }, []);

  const handleClearCache = async () => {
    setShowClearCacheConfirm(false);
    setIsClearingCache(true);
    setCacheClearMsg(null);
    try {
      const res = await fetch("/api/settings/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-cache" }),
      });
      const json = await res.json();
      if (json.success) {
        setCacheClearMsg(json.message);
        await fetchStorage();
      } else {
        setCacheClearMsg(`Error: ${json.error}`);
      }
    } catch (e) {
      setCacheClearMsg(`Failed: ${String(e)}`);
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleSaveBudget = async () => {
    try {
      setSaveStatus("Saving...");
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          budgetCapPhp: Number(capVal),
          fxUsdPhp: Number(fxVal),
          enforceDraftAt80: draftToggle,
          perReelSoftCapPhp: Number(softCapVal),
          maxReelsInFlight: Number(maxReelsVal),
          burnAiBadge: burnAiBadgeVal,
          cameraMotion: cameraMotionVal,
          reason: "Settings UI budget revision",
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setSaveStatus("Budget & concurrency settings saved!");
        if (data.auditLog) setAuditList(data.auditLog);
        await onRefreshBudget?.();
        setTimeout(() => setSaveStatus(null), 3500);
      } else {
        setSaveStatus(`Error: ${data.error}`);
      }
    } catch (e) {
      setSaveStatus(`Failed to save: ${String(e)}`);
    }
  };

  const handleSaveVoice = async () => {
    try {
      setSavingVoice(true);
      setVoiceSaveStatus("Saving...");
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voiceSettings: {
            stability: Number(stabilityVal),
            similarity: 0.75,
            style: Number(styleVal),
            speed: Number(speedVal),
          },
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setVoiceSaveStatus("Voice tuning settings saved!");
        setTimeout(() => setVoiceSaveStatus(null), 3500);
      } else {
        setVoiceSaveStatus(`Error: ${data.error}`);
      }
    } catch (e) {
      setVoiceSaveStatus(`Failed to save: ${String(e)}`);
    } finally {
      setSavingVoice(false);
    }
  };
  const [testPrompt, setTestPrompt] = useState(
    "Simple 3D render like an educational explainer animation. Exact side-on orthographic cross-section of ground and cabin setup with flat brown soil and green grass, 9:16 vertical, smooth rigid materials.",
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestKeyframeResult | null>({
    id: "f520ec88-c7cd-4544-97a9-02892f4647b0",
    imageUrl: "/api/settings/test-keyframe?id=f520ec88-c7cd-4544-97a9-02892f4647b0",
    mockMode: false,
    provider: "gemini",
    model: "gemini-2.5-flash-image",
    width: 1080,
    height: 1920,
    cached: false,
    costUsd: 0.039,
    costPhp: 2.48,
    estLivePhp: 2.48,
    latencyMs: 7723,
    attempts: 1,
  });
  const [testError, setTestError] = useState<string | null>(null);

  const handleTestKeyframe = async () => {
    if (testing) return;
    setTesting(true);
    setTestError(null);
    try {
      const res = await fetch("/api/settings/test-keyframe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: testPrompt }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTestError(json.error || "Keyframe test failed");
        return;
      }
      setTestResult(json as TestKeyframeResult);
      await onRefreshBudget?.();
    } catch (e) {
      setTestError(e instanceof Error ? e.message : "Keyframe test failed");
    } finally {
      setTesting(false);
    }
  };

  const [testVoiceText, setTestVoiceText] = useState(
    "Antigravity builds pixel-perfect short-form reels with autonomous AI agents.",
  );
  const [testingVoice, setTestingVoice] = useState(false);
  const [testVoiceResult, setTestVoiceResult] = useState<TestVoiceResult | null>({
    id: "53789232-9a7b-4c18-9dbb-47e3f9d350b2",
    audioUrl: "/api/settings/test-voice?id=53789232-9a7b-4c18-9dbb-47e3f9d350b2",
    mockMode: false,
    provider: "elevenlabs",
    model: "eleven_multilingual_v2",
    durationSec: 5.016,
    cached: false,
    costUsd: 0.0137,
    costPhp: 0.87,
    estLiveUsd: 0.0137,
    estLivePhp: 0.87,
    latencyMs: 1338,
    words: [
      { word: "Antigravity", start: 0, end: 0.743 },
      { word: "builds", start: 0.813, end: 1.068 },
      { word: "pixel-perfect", start: 1.138, end: 1.974 },
      { word: "short-form", start: 2.043, end: 2.612 },
      { word: "reels", start: 2.67, end: 2.949 },
      { word: "with", start: 2.995, end: 3.135 },
      { word: "autonomous", start: 3.181, end: 3.762 },
      { word: "AI", start: 3.82, end: 4.122 },
      { word: "agents.", start: 4.18, end: 5.016 },
    ],
  });
  const [testVoiceError, setTestVoiceError] = useState<string | null>(null);

  const [testShotPrompt, setTestShotPrompt] = useState(
    "Smooth cinematic push-in shot, pixel art studio interior, volumetric lighting",
  );
  const [testShotCamera, setTestShotCamera] = useState("push-in");
  const [testingShot, setTestingShot] = useState(false);
  const [testShotResult, setTestShotResult] = useState<TestShotResult | null>({
    id: "c8b41111-2222-3333-4444-555566667777",
    videoUrl: "/api/settings/test-shot?id=c8b41111-2222-3333-4444-555566667777",
    mockMode: false,
    provider: "vidu",
    model: "viduq1",
    durationSec: 5,
    cached: false,
    costUsd: 0.4,
    costPhp: 25.47,
    estLiveUsd: 0.4,
    estLivePhp: 25.47,
    latencyMs: 124000,
  });
  const [testShotError, setTestShotError] = useState<string | null>(null);

  const handleTestShot = async () => {
    if (testingShot) return;
    setTestingShot(true);
    setTestShotError(null);
    try {
      const res = await fetch("/api/settings/test-shot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: testShotPrompt, cameraMove: testShotCamera }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTestShotError(json.error || "Video test failed");
        return;
      }
      setTestShotResult(json as TestShotResult);
      await onRefreshBudget?.();
    } catch (e) {
      setTestShotError(e instanceof Error ? e.message : "Video test failed");
    } finally {
      setTestingShot(false);
    }
  };

  const handleTestVoice = async () => {
    if (testingVoice) return;
    setTestingVoice(true);
    setTestVoiceError(null);
    try {
      const res = await fetch("/api/settings/test-voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: testVoiceText }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTestVoiceError(json.error || "Voice test failed");
        return;
      }
      setTestVoiceResult(json as TestVoiceResult);
      await onRefreshBudget?.();
    } catch (e) {
      setTestVoiceError(e instanceof Error ? e.message : "Voice test failed");
    } finally {
      setTestingVoice(false);
    }
  };

  return (
    <div
      data-testid="settings-view"
      className="flex flex-col gap-4 max-w-4xl w-full pr-1 pb-16"
    >
      <div className="font-headline font-bold text-headline-sm uppercase text-on-surface">
        STUDIO SETTINGS & ENVIRONMENT
      </div>

      {/* Keyframe Generation Smoke Test */}
      <SteppedCard
        title="Keyframe Smoke Test (1080×1920 9:16)"
        subtitle={
          mockMode
            ? "MOCK_MODE=true — renders offline mock PNG at ₱0.00 spend (set MOCK_MODE=false + GEMINI_API_KEY in .env for real Gemini test)"
            : `LIVE GEMINI IMAGE TEST — est. ₱${Math.round(0.039 * fxUsdPhp * 100) / 100} ($0.039 USD) per uncached keyframe`
        }
      >
        <div className="space-y-3 font-mono text-label-sm">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              placeholder="Enter 9:16 scene prompt to test..."
              className="flex-1 px-2.5 py-1.5 bg-surface-container-lowest border border-[#272a3b] rounded text-body-xs text-on-surface focus:outline-none focus:border-primary"
            />
            <MechanicalButton
              variant="primary"
              size="sm"
              icon="image"
              disabled={testing || (!mockMode && !keys.gemini)}
              onClick={handleTestKeyframe}
            >
              {testing ? "GENERATING..." : "TEST 1 KEYFRAME"}
            </MechanicalButton>
          </div>

          {!mockMode && !keys.gemini && (
            <div className="p-2 bg-error-container/30 border border-error/50 rounded text-[11px] text-error">
              GEMINI_API_KEY is not set in .env. Set it or re-enable MOCK_MODE=true to test safely.
            </div>
          )}

          {testError && (
            <div className="p-2 bg-error-container/30 border border-error/50 rounded text-[11px] text-error">
              {testError}
            </div>
          )}

          {testResult && (
            <div className="p-3 bg-surface-container border border-[#272a3b] rounded flex flex-col sm:flex-row gap-4 items-center sm:items-start">
              <div className="h-56 aspect-[9/16] bg-black rounded border border-[#272a3b] overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src={testResult.imageUrl}
                  alt="Test 1 keyframe output"
                  className="max-w-full max-h-full w-auto h-full object-contain pixelated block"
                />
              </div>
              <div className="space-y-2 text-[11px] min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-secondary/15 border border-secondary/40 text-secondary font-bold">
                    {testResult.width}×{testResult.height} PNG
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-container-lowest border border-[#272a3b] text-primary">
                    {testResult.provider} · {testResult.model}
                  </span>
                  {testResult.cached && (
                    <span className="px-2 py-0.5 rounded bg-secondary/20 border border-secondary text-secondary font-bold">
                      CACHED (₱0)
                    </span>
                  )}
                </div>
                <div className="text-on-surface">
                  Charge:{" "}
                  <strong className="text-primary">
                    ₱{testResult.costPhp} est. (${testResult.costUsd.toFixed(4)} USD)
                  </strong>
                </div>
                {testResult.mockMode && (
                  <div className="text-on-surface-variant">
                    Projected real Gemini cost: ₱{testResult.estLivePhp} est. ($
                    {testResult.estLiveUsd.toFixed(4)} USD) per frame · ~₱
                    {(testResult.estLivePhp * 5).toFixed(2)} est. for 5 keyframes
                  </div>
                )}
                <div className="text-outline">Latency: {testResult.latencyMs}ms</div>
              </div>
            </div>
          )}
        </div>
      </SteppedCard>

      {/* Voice Tuning (ElevenLabs / Vox) */}
      <SteppedCard
        title="Voice Tuning (ElevenLabs / Vox)"
        subtitle="Natural conversational settings for Dan voice (stability 0.5, style 0.0–0.15, speed 1.0)"
      >
        <div className="space-y-4 font-mono text-label-sm">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-on-surface">Stability</span>
                <span className="text-primary font-bold">{stabilityVal.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.0"
                max="1.0"
                step="0.05"
                value={stabilityVal}
                onChange={(e) => setStabilityVal(parseFloat(e.target.value))}
                className="w-full accent-primary h-1.5 bg-surface-container-lowest rounded-lg cursor-pointer"
              />
              <span className="text-[10px] text-outline block mt-0.5">0.50 recommended for natural steadiness</span>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-on-surface">Style Exaggeration</span>
                <span className="text-primary font-bold">{styleVal.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.0"
                max="0.30"
                step="0.01"
                value={styleVal}
                onChange={(e) => setStyleVal(parseFloat(e.target.value))}
                className="w-full accent-primary h-1.5 bg-surface-container-lowest rounded-lg cursor-pointer"
              />
              <span className="text-[10px] text-outline block mt-0.5">0.0–0.15 recommended (avoids hype / instability)</span>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-on-surface">Speed</span>
                <span className="text-primary font-bold">{speedVal.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min="0.70"
                max="1.30"
                step="0.05"
                value={speedVal}
                onChange={(e) => setSpeedVal(parseFloat(e.target.value))}
                className="w-full accent-primary h-1.5 bg-surface-container-lowest rounded-lg cursor-pointer"
              />
              <span className="text-[10px] text-outline block mt-0.5">1.00x recommended for relaxed pacing</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-on-surface-variant">
              Active Voice ID: <code className="text-secondary">{activeVoiceId || "Rachel (default)"}</code>
            </span>
            <div className="flex items-center gap-3">
              {voiceSaveStatus && (
                <span className="text-[11px] text-secondary font-bold">{voiceSaveStatus}</span>
              )}
              <MechanicalButton
                variant="primary"
                size="sm"
                icon="save"
                disabled={savingVoice}
                onClick={handleSaveVoice}
              >
                {savingVoice ? "SAVING..." : "SAVE VOICE SETTINGS"}
              </MechanicalButton>
            </div>
          </div>
        </div>
      </SteppedCard>

      {/* Voiceover Generation Smoke Test */}
      <SteppedCard
        title="Voice Line Smoke Test (TTS Audio & Captions)"
        subtitle={
          mockMode
            ? "MOCK_MODE=true — renders offline synthetic voice at ₱0.00 spend (set MOCK_MODE=false + ELEVENLABS_API_KEY in .env for real voice)"
            : `LIVE TTS TEST — est. ₱${Math.round(0.00018 * 80 * fxUsdPhp * 100) / 100} (~$0.014 USD) per uncached narration line`
        }
      >
        <div className="space-y-3 font-mono text-label-sm">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={testVoiceText}
              onChange={(e) => setTestVoiceText(e.target.value)}
              placeholder="Enter narration line to synthesize..."
              className="flex-1 px-2.5 py-1.5 bg-surface-container-lowest border border-[#272a3b] rounded text-body-xs text-on-surface focus:outline-none focus:border-primary"
            />
            <MechanicalButton
              variant="secondary"
              size="sm"
              icon="audio"
              disabled={testingVoice || (!mockMode && !keys.elevenlabs && !keys.gemini)}
              onClick={handleTestVoice}
            >
              {testingVoice ? "RECORDING..." : "TEST 1 VOICE LINE"}
            </MechanicalButton>
          </div>

          {!mockMode && !keys.elevenlabs && !keys.gemini && (
            <div className="p-2 bg-error-container/30 border border-error/50 rounded text-[11px] text-error">
              Neither ELEVENLABS_API_KEY nor GEMINI_API_KEY is configured in .env. Re-enable MOCK_MODE=true or set an API key.
            </div>
          )}

          {testVoiceError && (
            <div className="p-2 bg-error-container/30 border border-error/50 rounded text-[11px] text-error">
              {testVoiceError}
            </div>
          )}

          {testVoiceResult && (
            <div className="p-3 bg-surface-container border border-[#272a3b] rounded flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-secondary/15 border border-secondary/40 text-secondary font-bold">
                    {testVoiceResult.durationSec}s AUDIO
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-container-lowest border border-[#272a3b] text-primary">
                    {testVoiceResult.provider} · {testVoiceResult.model}
                  </span>
                  {testVoiceResult.cached && (
                    <span className="px-2 py-0.5 rounded bg-secondary/20 border border-secondary text-secondary font-bold">
                      CACHED (₱0)
                    </span>
                  )}
                </div>
                <div className="text-on-surface text-[11px]">
                  Charge:{" "}
                  <strong className="text-primary">
                    ₱{testVoiceResult.costPhp} est. (${testVoiceResult.costUsd.toFixed(4)} USD)
                  </strong>
                </div>
              </div>

              <audio controls src={testVoiceResult.audioUrl} className="w-full h-8" />

              {testVoiceResult.words && testVoiceResult.words.length > 0 && (
                <div className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1">
                  <span className="text-[10px] text-outline uppercase block">WORD TIMINGS ({testVoiceResult.words.length} words)</span>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto text-[10px]">
                    {testVoiceResult.words.map((w, idx) => (
                      <span key={idx} className="px-1.5 py-0.5 bg-surface-container border border-[#272a3b] rounded text-on-surface">
                        <strong className="text-primary">{w.word}</strong>{" "}
                        <span className="text-outline text-[9px]">{w.start}s–{w.end}s</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {testVoiceResult.mockMode && (
                <div className="text-[11px] text-on-surface-variant">
                  Projected real ElevenLabs cost: ₱{testVoiceResult.estLivePhp} est. (${testVoiceResult.estLiveUsd.toFixed(4)} USD) per line · ~₱
                  {(testVoiceResult.estLivePhp * 5).toFixed(2)} est. for 5-beat voiceover
                </div>
              )}
              <div className="text-[10px] text-outline">Latency: {testVoiceResult.latencyMs}ms</div>
            </div>
          )}
        </div>
      </SteppedCard>

      {/* Video Assembly Smoke Test */}
      <SteppedCard
        title="Video Assembly Smoke Test (1080×1920 9:16)"
        subtitle={
          mockMode
            ? "MOCK_MODE=true — renders offline Ken Burns MP4 at ₱0.00 spend (set MOCK_MODE=false + VIDU_API_KEY/GEMINI_API_KEY in .env for real video test)"
            : `LIVE VIDEO TEST — est. ₱${Math.round(0.4 * fxUsdPhp * 100) / 100} ($0.40 USD) per 5s shot with Vidu`
        }
      >
        <div className="space-y-3 font-mono text-label-sm">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={testShotPrompt}
              onChange={(e) => setTestShotPrompt(e.target.value)}
              placeholder="Enter motion prompt for shot..."
              className="flex-1 px-2.5 py-1.5 bg-surface-container-lowest border border-[#272a3b] rounded text-body-xs text-on-surface focus:outline-hidden focus:border-primary"
            />
            <select
              value={testShotCamera}
              onChange={(e) => setTestShotCamera(e.target.value)}
              className="px-2 py-1.5 bg-surface-container-lowest border border-[#272a3b] rounded text-body-xs text-on-surface"
            >
              <option value="push-in">push-in</option>
              <option value="pan">pan</option>
              <option value="orbit">orbit</option>
              <option value="static">static</option>
            </select>
            <MechanicalButton
              variant="secondary"
              size="sm"
              icon="film"
              disabled={testingShot || (!mockMode && !keys.vidu && !keys.gemini)}
              onClick={handleTestShot}
            >
              {testingShot ? "RENDERING..." : "TEST 1 SHOT"}
            </MechanicalButton>
          </div>

          {!mockMode && !keys.vidu && !keys.gemini && (
            <div className="p-2 bg-error-container/30 border border-error/50 rounded text-[11px] text-error">
              Neither VIDU_API_KEY nor GEMINI_API_KEY is configured in .env. Re-enable MOCK_MODE=true or set an API key.
            </div>
          )}

          {testShotError && (
            <div className="p-2 bg-error-container/30 border border-error/50 rounded text-[11px] text-error">
              {testShotError}
            </div>
          )}

          {testShotResult && (
            <div className="p-3 bg-surface-container border border-[#272a3b] rounded flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-secondary/15 border border-secondary/40 text-secondary font-bold">
                    {testShotResult.durationSec}s VIDEO
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-container-lowest border border-[#272a3b] text-primary">
                    {testShotResult.provider} · {testShotResult.model}
                  </span>
                  {testShotResult.cached && (
                    <span className="px-2 py-0.5 rounded bg-secondary/20 border border-secondary text-secondary font-bold">
                      CACHED (₱0)
                    </span>
                  )}
                </div>
                <div className="text-on-surface text-[11px]">
                  Charge:{" "}
                  <strong className="text-primary">
                    ₱{testShotResult.costPhp} est. (${testShotResult.costUsd.toFixed(4)} USD)
                  </strong>
                </div>
              </div>

              <div className="aspect-[9/16] max-w-[180px] mx-auto rounded overflow-hidden border border-[#272a3b] bg-black">
                <video controls src={testShotResult.videoUrl} playsInline className="w-full h-full object-cover" />
              </div>

              {testShotResult.mockMode && (
                <div className="text-[11px] text-on-surface-variant">
                  Projected real Vidu cost: ₱{testShotResult.estLivePhp} est. (${testShotResult.estLiveUsd.toFixed(4)} USD) per 5s shot · ~₱
                  {(testShotResult.estLivePhp * 5).toFixed(2)} est. for 5-shot reel
                </div>
              )}
              <div className="text-[10px] text-outline">Latency: {testShotResult.latencyMs}ms</div>
            </div>
          )}
        </div>
      </SteppedCard>

      {/* Provider API Key Presence (Yes/No only, never expose secret values) */}
      <SteppedCard
        title="API Key Configuration"
        subtitle="Keys are stored securely in .env / .env.local and never exposed to the client"
      >
        <div className="space-y-3 font-mono text-label-sm">
          {[
            { id: "gemini", name: "Gemini API Key (Text, Image, Veo)", set: keys.gemini },
            { id: "elevenlabs", name: "ElevenLabs API Key (TTS Voice)", set: keys.elevenlabs },
            { id: "vidu", name: "Vidu API Key (Start-End2Video)", set: keys.vidu },
            { id: "openai", name: "OpenAI API Key (Text / DALL-E Fallback)", set: keys.openai },
            { id: "kling", name: "Kling API Key (Video Stub)", set: keys.kling },
          ].map((k) => (
            <div
              key={k.id}
              className="flex items-center justify-between p-3 bg-surface-container border border-[#272a3b] rounded"
            >
              <div>
                <span className="text-on-surface font-bold block">{k.name}</span>
                <span className="text-label-xs text-outline">
                  {k.id === "elevenlabs" && activeVoiceId
                    ? `Active Voice ID: ${activeVoiceId}`
                    : "Provider Authentication"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    k.set ? "bg-secondary shadow-[0_0_4px_#4edea3]" : "bg-outline"
                  }`}
                />
                <span
                  className={`font-mono text-label-xs font-bold px-2 py-0.5 rounded border ${
                    k.set
                      ? "bg-secondary-container/20 border-secondary text-secondary"
                      : "bg-surface-container-high border-[#272a3b] text-on-surface-variant"
                  }`}
                >
                  {k.set ? "CONFIGURED (YES)" : "NOT SET (NO)"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </SteppedCard>

      {/* Studio Runtime & Budget Policy */}
      <SteppedCard
        title="Pipeline & Budget Controls"
        subtitle="Editable database controls with immutable audit logging"
        action={
          <div className="flex items-center gap-2">
            {saveStatus && (
              <span className="font-mono text-label-xs text-primary font-bold">
                {saveStatus}
              </span>
            )}
            <button
              onClick={handleSaveBudget}
              className="px-3 py-1 bg-primary text-[#0b0d19] font-mono text-label-xs font-bold rounded hover:bg-primary-container"
            >
              SAVE BUDGET SETTINGS
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-label-sm">
          {/* Runtime Mode */}
          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-1">
            <span className="text-outline text-label-xs block">RUNTIME MODE</span>
            <div className="text-headline-sm font-bold text-primary">
              {mockMode ? "MOCK MODE (OFFLINE)" : "LIVE PRODUCTION"}
            </div>
            <p className="text-label-xs text-on-surface-variant pt-1">
              {mockMode
                ? "Offline fixtures with real ffmpeg rendering. Zero API credit spend."
                : "Real provider calls, billed against the budget cap."}
            </p>
          </div>

          {/* Monthly Budget Cap */}
          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
            <span className="text-outline text-label-xs block">MONTHLY BUDGET CAP (PHP)</span>
            <div className="flex items-center gap-2">
              <span className="text-secondary font-bold text-headline-sm">₱</span>
              <input
                type="number"
                value={capVal}
                onChange={(e) => setCapVal(e.target.value)}
                className="w-36 px-2.5 py-1 bg-surface-container-lowest border border-[#272a3b] rounded font-bold text-headline-sm text-secondary focus:border-secondary outline-none"
              />
            </div>
            <p className="text-label-xs text-on-surface-variant">
              Warn at 80% (force draft tiers). Hard stop at 100%. Revisions logged in audit trail.
            </p>
          </div>

          {/* FX USD to PHP */}
          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-outline text-label-xs block">FX RATE (USD TO PHP)</span>
              <span className="text-[10px] text-outline">Updated: {fxLastUpdated}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-on-surface font-bold text-headline-sm">₱</span>
              <input
                type="number"
                value={fxVal}
                onChange={(e) => setFxVal(e.target.value)}
                className="w-24 px-2.5 py-1 bg-surface-container-lowest border border-[#272a3b] rounded font-bold text-headline-sm text-on-surface focus:border-primary outline-none"
              />
              <span className="text-outline text-label-xs font-mono">/ $1.00 USD</span>
            </div>
            <p className="text-label-xs text-on-surface-variant">
              Conversion rate used for budget checks & reconciliation.
            </p>
          </div>

          {/* Thresholds & Soft Cap */}
          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
            <span className="text-outline text-label-xs block">THRESHOLDS & SOFT CAP</span>
            <div className="flex items-center justify-between pt-1">
              <span className="text-label-xs text-on-surface">Enforce Draft Tier at 80%:</span>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftToggle}
                  onChange={(e) => setDraftToggle(e.target.checked)}
                  className="accent-primary w-4 h-4"
                />
                <span className="text-label-xs font-bold text-primary">
                  {draftToggle ? "ACTIVE" : "OFF"}
                </span>
              </label>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#272a3b]">
              <span className="text-label-xs text-on-surface">Per-Reel Soft Cap:</span>
              <div className="flex items-center gap-1">
                <span className="text-label-xs text-primary">₱</span>
                <input
                  type="number"
                  value={softCapVal}
                  onChange={(e) => setSoftCapVal(e.target.value)}
                  className="w-20 px-1.5 py-0.5 bg-surface-container-lowest border border-[#272a3b] rounded text-label-xs font-bold text-primary focus:border-primary outline-none"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#272a3b]">
              <span className="text-label-xs text-on-surface">Max Reels In Flight:</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={maxReelsVal}
                  onChange={(e) => setMaxReelsVal(e.target.value)}
                  className="w-16 px-1.5 py-0.5 bg-surface-container-lowest border border-[#272a3b] rounded text-label-xs font-bold text-secondary focus:border-secondary outline-none text-center"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#272a3b]">
              <div>
                <span className="text-label-xs text-on-surface block">Burn-in Video AI Badge:</span>
                <span className="text-[10px] text-outline">Off by default; platform toggle recommended</span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={burnAiBadgeVal}
                  onChange={(e) => setBurnAiBadgeVal(e.target.checked)}
                  className="accent-primary w-4 h-4"
                />
                <span className="text-label-xs font-bold text-primary">
                  {burnAiBadgeVal ? "ON" : "OFF"}
                </span>
              </label>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#272a3b]">
              <div>
                <span className="text-label-xs text-on-surface block">Camera Motion:</span>
                <span className="text-[10px] text-outline">Reference pushes in on parts; Off / Subtle / Dynamic</span>
              </div>
              <select
                value={cameraMotionVal}
                onChange={(e) => setCameraMotionVal(e.target.value as any)}
                className="px-2 py-1 bg-surface-container-lowest border border-[#272a3b] rounded text-label-xs font-bold text-primary focus:border-primary outline-none"
              >
                <option value="reference">Reference (Push-in)</option>
                <option value="off">Off (Static)</option>
                <option value="subtle">Subtle</option>
                <option value="dynamic">Dynamic</option>
              </select>
            </div>
          </div>
        </div>

        {/* Cap Revision Audit Trail */}
        <div className="mt-4 pt-3 border-t border-[#272a3b]">
          <div className="flex justify-between items-center mb-2 font-mono text-label-xs text-outline uppercase">
            <span>Budget Cap Revision Audit Log</span>
            <span>{auditList.length} revisions recorded</span>
          </div>
          <div className="overflow-x-auto max-h-36">
            <table className="w-full text-left font-mono text-label-xs">
              <thead>
                <tr className="border-b border-[#272a3b] text-outline uppercase">
                  <th className="p-1.5">Timestamp</th>
                  <th className="p-1.5">Old Cap</th>
                  <th className="p-1.5">New Cap</th>
                  <th className="p-1.5">Reason</th>
                </tr>
              </thead>
              <tbody>
                {auditList.length > 0 ? (
                  auditList.map((a) => (
                    <tr key={a.id} className="border-b border-[#272a3b]/40 hover:bg-surface-container">
                      <td className="p-1.5 text-outline">{a.timestamp.slice(0, 19).replace("T", " ")}</td>
                      <td className="p-1.5 text-on-surface-variant">₱{a.oldCapPhp.toLocaleString()}</td>
                      <td className="p-1.5 font-bold text-secondary">₱{a.newCapPhp.toLocaleString()}</td>
                      <td className="p-1.5 text-outline truncate max-w-[200px]">{a.reason || "Manual update"}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="p-2 text-center text-outline">
                      No cap changes yet. Current cap is default (₱{budgetCapPhp.toLocaleString()}).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </SteppedCard>

      {/* Storage & Cache Management */}
      <SteppedCard
        title="Storage & Disk Management"
        subtitle="Manage job files and idempotent stage cache storage"
        action={
          <MechanicalButton
            variant="secondary"
            size="sm"
            onClick={() => setShowClearCacheConfirm(true)}
            disabled={isClearingCache}
            className="text-error border-error/50 hover:border-error"
          >
            {isClearingCache ? "CLEARING..." : "CLEAR CACHE"}
          </MechanicalButton>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-label-sm">
          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-1">
            <span className="text-outline text-label-xs block uppercase">Jobs Disk Usage</span>
            <div className="text-headline-sm font-bold text-primary">
              {storageData?.formattedSize || "..."}
            </div>
            <div className="text-[11px] text-on-surface-variant">
              {storageData?.totalFiles ?? 0} files across {storageData?.totalReels ?? 0} reels
            </div>
          </div>

          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-1">
            <span className="text-outline text-label-xs block uppercase">Cached Stage Runs</span>
            <div className="text-headline-sm font-bold text-secondary">
              {storageData?.totalCachedRuns ?? 0}
            </div>
            <div className="text-[11px] text-on-surface-variant">
              Idempotent stages skipped at ₱0 spend
            </div>
          </div>

          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-1">
            <span className="text-outline text-label-xs block uppercase">Total Artifacts</span>
            <div className="text-headline-sm font-bold text-on-surface">
              {storageData?.totalArtifacts ?? 0}
            </div>
            <div className="text-[11px] text-on-surface-variant">
              Images, audio clips, videos & manifests
            </div>
          </div>
        </div>

        {cacheClearMsg && (
          <div className="mt-3 p-2.5 rounded bg-surface-container border border-primary/50 text-body-xs font-mono text-primary">
            {cacheClearMsg}
          </div>
        )}
      </SteppedCard>

      <ConfirmDialog
        isOpen={showClearCacheConfirm}
        title="Clear Cache"
        message="Are you sure you want to clear the stage output cache? All subsequent pipeline reruns will re-render fresh from providers instead of using cached results."
        confirmLabel="CLEAR CACHE"
        cancelLabel="CANCEL"
        danger={true}
        onConfirm={handleClearCache}
        onCancel={() => setShowClearCacheConfirm(false)}
      />
    </div>
  );
}

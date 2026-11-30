"use client";

import React, { useEffect, useState } from "react";
import type { HeroTemplateManifest } from "@/server/pipeline/templateRegistry";

export function TemplatesView() {
  const [templates, setTemplates] = useState<HeroTemplateManifest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTemplates = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/templates");
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.templates)) {
        setTemplates(data.templates);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchTemplates();
  }, []);

  return (
    <div className="flex flex-col w-full h-full min-h-0 min-w-0 gap-4 overflow-y-auto p-4">
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-surface-container-low border border-[#272a3b] rounded shrink-0">
        <div className="flex items-center gap-3">
          <span className="material-symbols-outlined text-primary text-[24px]">view_in_ar</span>
          <div>
            <div className="font-headline font-bold text-headline-sm uppercase text-on-surface">
              HERO 3D TEMPLATES REGISTRY
            </div>
            <div className="font-mono text-label-xs text-on-surface-variant">
              Hand-built Blender cutaways that render directly into the Pocket Engineer pipeline
            </div>
          </div>
        </div>

        <button
          onClick={fetchTemplates}
          disabled={loading}
          className="px-3 py-1 bg-surface-container border border-[#272a3b] rounded font-mono text-label-xs text-on-surface hover:border-primary disabled:opacity-50"
        >
          {loading ? "SCANNING..." : "REFRESH TEMPLATES"}
        </button>
      </div>

      {error && (
        <div className="p-3 bg-error/10 border border-error/30 rounded text-error font-mono text-label-xs">
          Failed to load templates: {error}
        </div>
      )}

      {loading && (
        <div className="p-6 bg-surface-container-low border border-[#272a3b] rounded text-center font-mono text-label-sm text-on-surface-variant">
          Scanning C:\Pixel-Art-Office-Data\models\templates for *.template.json manifests...
        </div>
      )}

      {!loading && templates.length === 0 && !error && (
        <div className="p-8 bg-surface-container-low border border-[#272a3b] rounded text-center font-mono text-label-sm text-on-surface-variant space-y-2">
          <div>No template manifests found.</div>
          <div className="text-[11px] text-outline">
            Add a &lt;name&gt;.template.json next to your .blend in C:\Pixel-Art-Office-Data\models\templates\
          </div>
        </div>
      )}

      {/* Templates List */}
      <div className="space-y-6">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            data-testid={`template-card-${tpl.id}`}
            className="p-5 bg-surface-container-low border border-[#272a3b] rounded space-y-4 shadow-sm"
          >
            {/* Template Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#272a3b] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-headline font-bold text-title-md text-on-surface">
                    {tpl.name || tpl.id}
                  </h3>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-primary/50 text-primary font-bold uppercase bg-primary-container/20">
                    Template: {tpl.id}
                  </span>
                </div>
                <div className="font-mono text-label-xs text-on-surface-variant mt-0.5">
                  File: <code className="text-secondary">{tpl.blendFile}</code> · {tpl.fps} FPS · {tpl.totalFrames} Frames ({(tpl.totalFrames / tpl.fps).toFixed(1)}s) · Brand Palette v{tpl.brandPaletteVersion}
                </div>
              </div>
            </div>

            {/* Keywords */}
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase text-outline">
                Matched Topic Keywords / Aliases
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tpl.topicKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="font-mono text-[11px] px-2 py-0.5 bg-surface-container border border-[#272a3b] rounded text-on-surface"
                  >
                    "{kw}"
                  </span>
                ))}
              </div>
            </div>

            {/* Preview Strip */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase text-outline">
                <span>Beat Timeline Preview Strip</span>
                <span>Frames: 45, 155, 300, 465, 645, 830</span>
              </div>
              <div className="h-44 w-full bg-black rounded border border-[#272a3b] overflow-hidden flex items-center justify-center">
                <img
                  src={`/api/templates/${tpl.id}/preview`}
                  alt={`${tpl.name} Preview Strip`}
                  className="w-full h-full object-contain pixelated"
                  onError={(e) => {
                    // Fallback placeholder
                    (e.target as HTMLImageElement).style.display = "none";
                  }}
                />
              </div>
            </div>

            {/* Timeline Beats Accordion */}
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase text-outline">
                Beats Timeline Markers ({tpl.beats.length} Beats)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {tpl.beats.map((beat, idx) => {
                  const durationSec = ((beat.end - beat.start + 1) / tpl.fps).toFixed(1);
                  return (
                    <div
                      key={beat.id}
                      className="p-2.5 bg-surface-container border border-[#272a3b] rounded font-mono text-label-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-on-surface font-bold">
                        <span>Beat {idx}: {beat.id}</span>
                        <span className="text-primary">{durationSec}s</span>
                      </div>
                      <div className="text-[10px] text-on-surface-variant">
                        Frames {beat.start}..{beat.end} · Camera: {beat.camera}
                      </div>
                      <div className="text-[11px] text-outline line-clamp-2">
                        {beat.purpose}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Animated Objects */}
            {tpl.animatedObjects.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-[#272a3b]/60">
                <div className="font-mono text-[10px] uppercase text-outline">
                  Rig Animated Object Channels ({tpl.animatedObjects.length} Objects)
                </div>
                <div className="flex flex-wrap gap-1">
                  {tpl.animatedObjects.map((obj) => (
                    <span
                      key={obj}
                      className="font-mono text-[10px] px-1.5 py-0.5 bg-surface-container-lowest border border-[#272a3b] rounded text-on-surface-variant"
                    >
                      {obj}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

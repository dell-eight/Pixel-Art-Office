import { prisma } from "@/server/db";
import { getSettingValue } from "./budget";

export interface ConfiguredVoiceSettings {
  stability: number;
  similarity: number;
  style: number;
  speed: number;
}

/**
 * Natural voice settings for Dan voice:
 * stability 0.5, similarity_boost 0.75, style 0.0–0.15 (default 0.05), use_speaker_boost true, speed 1.0.
 * Eliminates energetic hype overrides so narration sounds natural and conversational.
 */
export const DEFAULT_NATURAL_VOICE_SETTINGS: ConfiguredVoiceSettings = {
  stability: 0.5,
  similarity: 0.75,
  style: 0.05,
  speed: 1.0,
};

export async function getConfiguredVoiceSettings(): Promise<ConfiguredVoiceSettings> {
  try {
    const raw = await getSettingValue("voice_settings");
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        stability: typeof parsed.stability === "number" ? Math.max(0, Math.min(1, parsed.stability)) : 0.5,
        similarity: typeof parsed.similarity === "number" ? Math.max(0, Math.min(1, parsed.similarity)) : 0.75,
        style: typeof parsed.style === "number" ? Math.max(0, Math.min(1, parsed.style)) : 0.05,
        speed: typeof parsed.speed === "number" ? Math.max(0.5, Math.min(2.0, parsed.speed)) : 1.0,
      };
    }
  } catch {
    // DB offline or fallback
  }
  return { ...DEFAULT_NATURAL_VOICE_SETTINGS };
}

export async function saveConfiguredVoiceSettings(
  settings: Partial<ConfiguredVoiceSettings>,
): Promise<ConfiguredVoiceSettings> {
  const current = await getConfiguredVoiceSettings();
  const merged: ConfiguredVoiceSettings = {
    stability: typeof settings.stability === "number" ? Math.max(0, Math.min(1, settings.stability)) : current.stability,
    similarity: typeof settings.similarity === "number" ? Math.max(0, Math.min(1, settings.similarity)) : current.similarity,
    style: typeof settings.style === "number" ? Math.max(0, Math.min(1, settings.style)) : current.style,
    speed: typeof settings.speed === "number" ? Math.max(0.5, Math.min(2.0, settings.speed)) : current.speed,
  };

  try {
    await prisma.setting.upsert({
      where: { key: "voice_settings" },
      update: { valueJson: JSON.stringify(merged) },
      create: { key: "voice_settings", valueJson: JSON.stringify(merged) },
    });
  } catch {
    // DB offline fallback
  }

  return merged;
}

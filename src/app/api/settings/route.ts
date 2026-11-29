import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { DEFAULT_VOICE_ID } from "@/server/providers/elevenlabs";
import {
  getBudgetSettings,
  updateBudgetCap,
  getBudgetCapAuditLog,
  getSettingValue,
} from "@/server/pipeline/budget";
import {
  getConfiguredVoiceSettings,
  saveConfiguredVoiceSettings,
} from "@/server/pipeline/voiceSettings";

export const dynamic = "force-dynamic";

/**
 * Returns configuration settings, budget controls, and API keys presence.
 * Never sends or exposes actual secret key values to the client!
 */
export async function GET() {
  const e = env();
  const budgetSettings = await getBudgetSettings(prisma);
  const auditLog = await getBudgetCapAuditLog(prisma);
  const maxReelsVal = await getSettingValue("maxReelsInFlight");
  const maxReelsInFlight = maxReelsVal ? parseInt(maxReelsVal, 10) || 1 : 1;
  const burnAiBadgeVal = await getSettingValue("burnAiBadge");
  const burnAiBadge = burnAiBadgeVal === "true";
  const cameraMotionVal = await getSettingValue("cameraMotion");
  const cameraMotion = cameraMotionVal || "reference";
  const voiceSettings = await getConfiguredVoiceSettings();

  return Response.json({
    mockMode: e.MOCK_MODE,
    budgetCapPhp: budgetSettings.budgetCapPhp,
    fxUsdPhp: budgetSettings.fxUsdPhp,
    fxLastUpdated: budgetSettings.fxLastUpdated,
    enforceDraftAt80: budgetSettings.enforceDraftAt80,
    perReelSoftCapPhp: budgetSettings.perReelSoftCapPhp,
    maxReelsInFlight,
    burnAiBadge,
    cameraMotion,
    activeVoiceId: e.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID,
    voiceSettings,
    auditLog,
    keys: {
      gemini: Boolean(e.GEMINI_API_KEY && e.GEMINI_API_KEY.length > 0),
      elevenlabs: Boolean(e.ELEVENLABS_API_KEY && e.ELEVENLABS_API_KEY.length > 0),
      vidu: Boolean(e.VIDU_API_KEY && e.VIDU_API_KEY.length > 0),
      openai: Boolean(e.OPENAI_API_KEY && e.OPENAI_API_KEY.length > 0),
      kling: Boolean(e.KLING_API_KEY && e.KLING_API_KEY.length > 0),
    },
  });
}

/**
 * Updates budget caps, FX rate, and threshold toggles in DB.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    let auditResult = null;

    if (typeof body.budgetCapPhp === "number" && body.budgetCapPhp > 0) {
      const reason = typeof body.reason === "string" ? body.reason : "Updated from Settings UI";
      auditResult = await updateBudgetCap(prisma, body.budgetCapPhp, reason);
    }

    if (typeof body.fxUsdPhp === "number" && body.fxUsdPhp > 0) {
      await prisma.setting.upsert({
        where: { key: "fx_usd_php" },
        update: { valueJson: JSON.stringify(body.fxUsdPhp) },
        create: { key: "fx_usd_php", valueJson: JSON.stringify(body.fxUsdPhp) },
      });
      const nowStr = new Date().toISOString().slice(0, 10);
      await prisma.setting.upsert({
        where: { key: "fx_last_updated" },
        update: { valueJson: JSON.stringify(nowStr) },
        create: { key: "fx_last_updated", valueJson: JSON.stringify(nowStr) },
      });
    }

    if (typeof body.enforceDraftAt80 === "boolean") {
      await prisma.setting.upsert({
        where: { key: "enforce_draft_tier_at_80" },
        update: { valueJson: JSON.stringify(body.enforceDraftAt80) },
        create: { key: "enforce_draft_tier_at_80", valueJson: JSON.stringify(body.enforceDraftAt80) },
      });
    }

    if (typeof body.perReelSoftCapPhp === "number" && body.perReelSoftCapPhp > 0) {
      await prisma.setting.upsert({
        where: { key: "per_reel_soft_cap_php" },
        update: { valueJson: JSON.stringify(body.perReelSoftCapPhp) },
        create: { key: "per_reel_soft_cap_php", valueJson: JSON.stringify(body.perReelSoftCapPhp) },
      });
    }

    if (typeof body.maxReelsInFlight === "number" && body.maxReelsInFlight >= 1) {
      await prisma.setting.upsert({
        where: { key: "maxReelsInFlight" },
        update: { valueJson: JSON.stringify(body.maxReelsInFlight) },
        create: { key: "maxReelsInFlight", valueJson: JSON.stringify(body.maxReelsInFlight) },
      });
    }

    if (typeof body.burnAiBadge === "boolean") {
      await prisma.setting.upsert({
        where: { key: "burnAiBadge" },
        update: { valueJson: JSON.stringify(body.burnAiBadge) },
        create: { key: "burnAiBadge", valueJson: JSON.stringify(body.burnAiBadge) },
      });
    }

    if (
      typeof body.cameraMotion === "string" &&
      ["reference", "off", "subtle", "dynamic"].includes(body.cameraMotion)
    ) {
      await prisma.setting.upsert({
        where: { key: "cameraMotion" },
        update: { valueJson: JSON.stringify(body.cameraMotion) },
        create: { key: "cameraMotion", valueJson: JSON.stringify(body.cameraMotion) },
      });
    }

    if (body.voiceSettings && typeof body.voiceSettings === "object") {
      await saveConfiguredVoiceSettings(body.voiceSettings);
    }

    const updated = await getBudgetSettings(prisma);
    const auditLog = await getBudgetCapAuditLog(prisma);
    const voiceSettings = await getConfiguredVoiceSettings();

    return Response.json({
      ok: true,
      settings: updated,
      voiceSettings,
      auditLog,
      auditResult,
    });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 400 });
  }
}

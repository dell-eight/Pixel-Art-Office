import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { STYLE_REF_IMAGE_PATH } from "@/shared/styleLock";

export interface StyleRefInfo {
  path: string;
  exists: boolean;
  sizeBytes: number;
  sha256: string;
  isRealReference: boolean;
}

/**
 * Reads and inspects the style reference image (assets/style/flat-cutaway-ref.png).
 * Confirms whether it is the real reference frame from the One More Part storm-drain reel
 * (high-res 1080x1920 PNG, ~2.55 MB) vs a low-res placeholder.
 */
export function getStyleReferenceInfo(customPath?: string): StyleRefInfo {
  const refPath = customPath ?? path.resolve(process.cwd(), STYLE_REF_IMAGE_PATH);
  try {
    if (fs.existsSync(refPath)) {
      const buf = fs.readFileSync(refPath);
      const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
      return {
        path: refPath,
        exists: true,
        sizeBytes: buf.length,
        sha256,
        // The real reference frame is ~2.55MB (2,554,783 bytes)
        isRealReference: buf.length > 500_000,
      };
    }
  } catch {
    // ignore
  }
  return {
    path: refPath,
    exists: false,
    sizeBytes: 0,
    sha256: "",
    isRealReference: false,
  };
}

/**
 * Logs the reference frame status at Build-Up start to console and pipeline recorder.
 */
export async function logStyleReferenceStatus(rec?: {
  log: (level: "info" | "warn" | "error", role: any, message: string) => Promise<void>;
}): Promise<StyleRefInfo> {
  const info = getStyleReferenceInfo();
  const msg = `[BUILD-UP STYLE REF] Size: ${info.sizeBytes} bytes, SHA256: ${info.sha256} (${info.isRealReference ? "REAL REFERENCE" : "PLACEHOLDER"})`;
  console.log(msg);
  if (rec) {
    await rec.log("info", "artDirector", msg);
  }
  return info;
}

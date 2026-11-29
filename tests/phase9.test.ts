import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { redactSecret } from "@/server/providers/retry";
import { EMPLOYEES, ROLE_DESK_CODE } from "@/shared/roster";
import { DESK_STATIONS } from "@/shared/officeGrid";

// Mock DB for isolated fast unit testing
vi.mock("@/server/db", () => {
  return {
    prisma: {
      setting: {
        findUnique: vi.fn().mockResolvedValue({ key: "maxReelsInFlight", valueJson: "2" }),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn().mockResolvedValue({}),
      },
      job: {
        count: vi.fn().mockImplementation(async (args?: { where?: { state?: unknown } }) => {
          if (args?.where?.state === "QUEUED") return 1;
          return 0; // in flight
        }),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({}),
      },
      stageRun: {
        count: vi.fn().mockResolvedValue(12),
        updateMany: vi.fn().mockResolvedValue({ count: 5 }),
      },
      artifact: {
        count: vi.fn().mockResolvedValue(8),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
    },
  };
});

describe("Phase 9: Reliability, Security, and Polish", () => {
  describe("Security: Secret redaction & no leaked keys", () => {
    it("redacts raw secrets and pattern-matched secrets in error messages", () => {
      const dummyKey = "test_secret_key_1234567890abcdef";
      const errMsg = `Failed connecting to endpoint with key=${dummyKey} and Bearer abcdef1234567890`;
      const cleaned = redactSecret(errMsg, dummyKey);

      expect(cleaned).not.toContain(dummyKey);
      expect(cleaned).toContain("[REDACTED]");
    });

    it("ensures .env.example contains all required environment keys with empty secret defaults", () => {
      const examplePath = path.resolve(process.cwd(), ".env.example");
      expect(fs.existsSync(examplePath)).toBe(true);

      const content = fs.readFileSync(examplePath, "utf-8");

      // Verify essential configuration vars
      expect(content).toContain("DATABASE_URL=");
      expect(content).toContain("MOCK_MODE=");
      expect(content).toContain("GEMINI_API_KEY=");
      expect(content).toContain("ELEVENLABS_API_KEY=");
      expect(content).toContain("VIDU_API_KEY=");
      expect(content).toContain("BUDGET_CAP_PHP=");
      expect(content).toContain("FX_USD_PHP=");
      expect(content).toContain("MAX_REELS_IN_FLIGHT=");

      // Ensure secret keys in example are completely empty
      const geminiLine = content.split("\n").find((l) => l.startsWith("GEMINI_API_KEY="));
      const elevenLine = content.split("\n").find((l) => l.startsWith("ELEVENLABS_API_KEY="));
      const viduLine = content.split("\n").find((l) => l.startsWith("VIDU_API_KEY="));

      expect(geminiLine?.trim()).toBe("GEMINI_API_KEY=");
      expect(elevenLine?.trim()).toBe("ELEVENLABS_API_KEY=");
      expect(viduLine?.trim()).toBe("VIDU_API_KEY=");
    });

    it("verifies GET /api/settings never exposes secret keys, only booleans", async () => {
      const { GET: getSettings } = await import("@/app/api/settings/route");
      const res = await getSettings();
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data).toHaveProperty("keys");
      expect(typeof data.keys.gemini).toBe("boolean");
      expect(typeof data.keys.elevenlabs).toBe("boolean");
      expect(typeof data.keys.vidu).toBe("boolean");

      // Ensure no raw string keys are returned
      expect(data.keys.geminiKey).toBeUndefined();
      expect(data.keys.elevenlabsKey).toBeUndefined();
      expect(data.keys.viduKey).toBeUndefined();
    });
  });

  describe("Visual Polish: Canonical names and desk station alignment", () => {
    it("has 8 canonical employees with consistent desk codes", () => {
      expect(EMPLOYEES).toHaveLength(8);

      const names = EMPLOYEES.map((e) => e.name);
      expect(names).toEqual(["Pip", "Sam", "Dan", "Mia", "Kai", "Vox", "Eve", "Sol"]);

      // Verify every employee has a registered desk station
      for (const emp of EMPLOYEES) {
        const deskCode = ROLE_DESK_CODE[emp.id];
        expect(deskCode).toBeDefined();
        const station = DESK_STATIONS.find((d) => d.code === deskCode);
        expect(station).toBeDefined();
        expect(station?.role).toBe(emp.id);
      }
    });
  });

  describe("Reliability: Concurrency Queue & Storage Management", () => {
    it("reports queue status and enforces max in-flight setting", async () => {
      const {
        getMaxReelsInFlight,
        getQueueStatus,
        shouldQueueJob,
        markJobRunning,
        markJobFinished,
      } = await import("@/server/pipeline/queue");

      const maxInFlight = await getMaxReelsInFlight();
      expect(maxInFlight).toBe(2);

      const status = await getQueueStatus();
      expect(status).toHaveProperty("inFlight");
      expect(status).toHaveProperty("queued");
      expect(status.queued).toBe(1);
      expect(status.maxInFlight).toBe(2);

      // Test shouldQueueJob logic (0 in-flight < 2 max => false)
      const shouldQueue = await shouldQueueJob();
      expect(shouldQueue).toBe(false);

      // Test in-memory deduplication set
      markJobRunning("test-job-999");
      markJobFinished("test-job-999");
    });

    it("provides storage usage statistics and allows clearing cache", async () => {
      const { GET: getStorage, POST: postStorage } = await import("@/app/api/settings/storage/route");

      const getRes = await getStorage();
      const storageData = await getRes.json();
      if (getRes.status !== 200) {
        console.error("DEBUG STORAGE ERROR:", storageData);
      }
      expect(getRes.status).toBe(200);

      expect(storageData).toHaveProperty("totalBytes");
      expect(storageData).toHaveProperty("formattedSize");
      expect(storageData).toHaveProperty("totalReels");
      expect(storageData).toHaveProperty("totalCachedRuns");
      expect(storageData.totalCachedRuns).toBe(12);

      // Test clear cache action
      const postReq = new Request("http://localhost:3000/api/settings/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-cache" }),
      });

      const postRes = await postStorage(postReq);
      expect(postRes.status).toBe(200);
      const postData = await postRes.json();
      expect(postData.clearedRuns).toBe(5);
    });
  });
});

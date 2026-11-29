/**
 * PublisherProvider interface stub for Phase 7:
 * Direct social publishing stays manual (download export.zip and upload yourself).
 * This interface stub defines the contract for future automated platform API integration.
 */
export interface PublishTarget {
  platform: "tiktok" | "instagram" | "youtube" | "facebook";
  title?: string;
  caption: string;
  hashtags: string[];
  aiDisclosure: string;
  mediaPath: string;
  coverPath?: string;
  scheduledTime?: string;
}

export interface PublishResult {
  ok: boolean;
  publishedUrl?: string;
  externalPostId?: string;
  error?: string;
}

export interface PublisherProvider {
  readonly name: string;
  readonly enabled: boolean;
  publish(target: PublishTarget): Promise<PublishResult>;
}

export class DisabledManualPublisherProvider implements PublisherProvider {
  readonly name = "manual-only";
  readonly enabled = false;

  async publish(target: PublishTarget): Promise<PublishResult> {
    return {
      ok: false,
      error:
        `Direct API publishing to ${target.platform} is currently disabled in Phase 7. ` +
        `Please download the export bundle and publish manually.`,
    };
  }
}

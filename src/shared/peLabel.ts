/** "Ep N · machine" for a Pocket Engineer job (from its brief JSON), or null for other modes. Pure. */
export function peEpisodeLabel(briefJson: string | null | undefined): string | null {
  if (!briefJson) return null;
  try {
    const b = JSON.parse(briefJson) as { mode?: string; episodeNumber?: number; machine?: string };
    if (b.mode !== "pocket-engineer") return null;
    if (b.episodeNumber && b.machine) return `Ep ${b.episodeNumber} · ${b.machine}`;
    if (b.episodeNumber) return `Ep ${b.episodeNumber}`;
    return b.machine ?? null;
  } catch {
    return null;
  }
}

import { activeRuns, recentRunEvents, subscribeRunEvents } from "@/server/peStudio/activity";

export const dynamic = "force-dynamic";

/** Server-Sent Events for the studio: a snapshot of what is running, then every stage event as it happens. */
export async function GET(req: Request) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let active = true;
      const send = (payload: unknown) => {
        if (!active) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          active = false;
        }
      };
      const unsubscribe = subscribeRunEvents((event) => send({ kind: "event", event }));
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          active = false;
          clearInterval(heartbeat);
        }
      }, 15_000);
      req.signal.addEventListener("abort", () => {
        active = false;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
      send({ kind: "snapshot", running: [...activeRuns().keys()], recent: recentRunEvents() });
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}

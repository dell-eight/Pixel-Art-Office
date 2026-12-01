import { env } from "@/server/env";
import { writingFilms } from "../activity";
import { applyRevision, createFilm, ledgerUsage, readFilmText } from "../filmFiles";
import { filmsRoot } from "../films";
import { existingTopics, findDuplicate } from "./context";
import { openAiModel, type PeModel } from "./model";
import { runWriter, WriterError, type WriterOutput } from "./writer";

/** What the routes call. Kept apart from the routes so it can be tested with a fake model. */

export class StudioAiError extends Error {
  constructor(
    message: string,
    readonly status: 409 | 422 | 503 = 422,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

let override: PeModel | null = null;
/** Tests pass a fake model here; null goes back to OpenAI. */
export function setModelForTests(m: PeModel | null): void {
  override = m;
}
const model = (): PeModel => override ?? openAiModel();
export const getModel = model;
/** Is there a model to call? (a test fake, or an OpenAI key in .env) */
export const hasModel = (): boolean => !!override || !!(env().OPENAI_API_KEY || process.env.OPENAI_API_KEY);

/** one Writer call at a time: each one spends credits */
let busy = false;
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (busy) throw new StudioAiError("The Writer is already working on another film.", 409);
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

/** Topic in, film folder out. Refuses a topic that is already a film unless `force` says the producer knows. */
export async function createFromTopic(topic: string, opts: { force?: boolean; root?: string } = {}): Promise<{ name: string; dir: string; costUsd: number }> {
  const t = topic.trim();
  if (t.length < 3 || t.length > 160) throw new StudioAiError("Give a topic of 3 to 160 characters.");
  const root = opts.root ?? filmsRoot();
  const dup = findDuplicate(t, existingTopics(root));
  if (dup && !opts.force) throw new StudioAiError(`${dup.why} (folder "${dup.name}"). The playbook never repeats a topic.`, 409, { duplicate: dup });
  return exclusive(async () => {
    let result;
    try {
      result = await runWriter(model(), { topic: t });
    } catch (e) {
      // a Writer that gave up still spent the credits: put them on the ledger
      if (e instanceof WriterError) await ledgerUsage(e.usage);
      throw new StudioAiError(e instanceof Error ? e.message : String(e), 503);
    }
    const made = createFilm(result.output, result.usage, root);
    await ledgerUsage(result.usage);
    return { ...made, costUsd: result.usage.reduce((n, u) => n + u.estUsd, 0) };
  });
}

/** "Request changes" at Gate 1: the Writer rewrites from the note and Gate 1 goes back to waiting. */
export async function reviseFilm(name: string, dir: string, note: string): Promise<{ costUsd: number }> {
  const n = note.trim();
  if (n.length < 3) throw new StudioAiError("Say what to change (a few words at least).");
  const { script, treatment, post } = readFilmText(dir);
  if (!script || !post) throw new StudioAiError("This film has no script to revise.");
  const previous: WriterOutput = {
    title: post.title,
    topic: post.topic,
    pillar: post.pillar ?? "",
    slot: post.slot ?? "",
    hookType: post.hook_type ?? "",
    oneIdea: post.one_idea ?? "",
    aha: post.aha ?? "",
    sequelIdea: post.sequel_idea ?? "",
    treatment,
    script,
    caption: post.caption,
    hashtags: post.hashtags,
  };
  return exclusive(async () => {
    writingFilms().add(name);
    try {
      let result;
      try {
        result = await runWriter(model(), { topic: post.topic, revision: { note: n, previous } });
      } catch (e) {
        if (e instanceof WriterError) await ledgerUsage(e.usage);
        throw new StudioAiError(e instanceof Error ? e.message : String(e), 503);
      }
      applyRevision(dir, result.output, result.usage);
      await ledgerUsage(result.usage);
      return { costUsd: result.usage.reduce((a, u) => a + u.estUsd, 0) };
    } finally {
      writingFilms().delete(name);
    }
  });
}

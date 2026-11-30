# Running the Pocket Engineer plan in Claude Code

Plan: `pocket-engineer-plan/IMPLEMENTATION_PLAN.md` (read it first; every prompt below points at it).

## One-time setup

```powershell
cd C:\Repo\Pixel-Art-Office
git status                      # commit or stash anything you care about first
git checkout -b feature/pocket-engineer-workflow
npm.cmd test                    # record the baseline: what passes today
npm.cmd run typecheck
claude
```

Tips
- **One phase per Claude Code session.** Start each phase with `/clear` (or a new session) and paste that phase's prompt. The plan file carries the context, so you don't need a long chat history.
- **Use plan mode** (Shift+Tab until it says plan) for phases 2, 5, 6, 8 and 10. Read its plan before approving edits.
- **Commit after every phase** once tests pass, so you can roll back one phase without losing the rest.
- If PowerShell blocks `npm`, use `npm.cmd` / `npx.cmd`.
- Keep `MOCK_MODE=true` in `.env` for every phase except the final live run. Nothing here needs paid keys until phase 12.

## Rules to paste at the start of every session

```
Working on C:\Repo\Pixel-Art-Office. We are implementing pocket-engineer-plan/IMPLEMENTATION_PLAN.md one phase at a time.
Rules:
- Read AGENTS.md first. This is Next 16 with breaking changes: read the relevant guide in node_modules/next/dist/docs/ before touching any route, page or config.
- Do ONLY the phase I name. Don't start the next one.
- Add a new "pocket-engineer" brief mode. Do not change behaviour of the existing "standard" or "build-up" modes; their tests must keep passing.
- Don't grow src/server/pipeline/stateMachine.ts (120 KB). Put new logic in src/server/pipeline/pocketEngineer/ and call it from the state machine.
- Keep MOCK_MODE=true. No real provider calls, no secrets in code, never edit .env.
- Write or update vitest tests for the phase's "Done when" checks.
- Before finishing: npm.cmd run typecheck and npm.cmd test must pass. Then summarise what changed and what's left, and stop.
- Don't commit. I'll review the diff and commit myself.
```

---

## Phase prompts

### Phase 0: Groundwork
```
Implement Phase 0 of pocket-engineer-plan/IMPLEMENTATION_PLAN.md.
Add "pocket-engineer" to BriefSchema.mode (default), PE_REEL constants, optional episodeNumber/machine/batchId on the brief, the new env keys in src/server/env.ts and .env.example, and src/shared/pocketEngineer.ts holding the master style prompt, avoid line, accent hex, hashtags, CTA line, voice settings and file-naming helpers (copy the style prompt and avoid line verbatim from the plan's source playbook, which I'll paste below). Make the mode selectable in NewReelModal.tsx, falling through to standard for now. Add tests/pocketEngineer.config.test.ts.
[paste the "Look" section of production-playbook.md here]
```

### Phase 1: Rewrite the content
```
Implement Phase 1. Rewrite all 8 roles in docs/employee_skills.md for the playbook series (55–60 s, ~130 words, 10 shots, orange-part style, etc.), then update prisma/seed.ts to write them as SkillVersion v2 with activeVersion=2 (keep v1 intact). Replace src/shared/checklists.ts, add PE_MASTER_STYLE / PE_AVOID_LINE and assemblePocketEngineerImagePrompt() to src/shared/styleLock.ts, and fix the fallback prompt in src/server/pipeline/skills.ts. Extend tests/styleLock.test.ts. Show me the new Producer and Scriptwriter prompts before finishing.
```

### Phase 2: Episode plan (use plan mode)
```
Implement Phase 2: PeShotSchema, PeEpisodePlanSchema with the superRefine rules, the pocket-engineer branch for BRIEFED/SCRIPTING in src/server/pipeline/pocketEngineer/, the narration sync check, episode-plan.md output, and the Gate 1 shot-table UI in GateReviewPanel.tsx. Add tests/pePlan.test.ts. Plan first, then implement.
```

### Phase 3: Anatomy
```
Implement Phase 3: PartsSheetSchema, the new ANATOMY stage/state (Dan) after Gate 1, search grounding in providers/gemini.ts if missing, per-image Gemini prompts and Vidu prompts in ART_PLANNING, and the prompt lint in pocketEngineer/promptLint.ts. Add tests/peAnatomy.test.ts.
```

### Phase 4: Stills
```
Implement Phase 4: imageSize in providers/gemini.ts, pocketEngineer/stills.ts (shot 1 first as reference, -end images as edits of -start), file naming, mirroring to PE_OUTPUT_ROOT, cache invalidation of a -end when its -start is rerolled, and the upload-a-file-into-a-slot path.
```

### Phase 5: Image review (use plan mode)
```
Implement Phase 5: pocketEngineer/imageReview.ts with the code-only checks (orange region count, pair difference, changed-region location, framing drift) using @napi-rs/canvas, plus the vision checks via the existing vision helpers, and the Gate 2 UI (pairs side by side, diff overlay, reroll / edit prompt / upload). Tests must use fixtures and need no network: tests/peImageReview.test.ts.
```

### Phase 6: Clips and clip gate (use plan mode)
```
Implement Phase 6: PE-mode Vidu start-end calls, pocketEngineer/clips.ts (one stricter retry, then hardcut fallback, reverse shots need no generation), the new CLIP_REVIEW gate in types.ts, its UI and office-floor gate door, and credits tracked in the ledger. Disable Veo/Ken Burns fallbacks in PE mode only.
```

### Phase 7: Voiceover
```
Implement Phase 7: single-request ElevenLabs with timestamps, fixed voice id and settings, respelling map, no Gemini TTS fallback in PE mode, shotTimings from word timestamps, one-word-per-cue SRT, and the respelling button in VoiceCaptionInspector.tsx. Add tests/peVoice.test.ts.
```

### Phase 8: CapCut kit and export check (use plan mode)
```
Implement Phase 8a and 8b: pocketEngineer/editKit.ts (folders, edit-sheet.md/.csv with the Images used column, capcut-checklist.md, optional animatic), the AWAITING_EDIT state, the export upload on Eve's inspector, the PE profile in qcEngine.ts (1080x1920, H.264, 30 fps, 45–60 s, AAC 48 kHz, -14 to -16 LUFS, true peak, caption position) and the one-click loudness fix. tests/peExportQc.test.ts must generate fixtures with ffmpeg: one matching the Episode 1 failure (720x1280, H.265, 60 fps, about -21.7 LUFS) and one good file.
```

> **If you only do one thing first:** run Phase 0, then Phase 8b on its own. It stops a repeat of the Episode 1 export problems.

### Phase 9: Post
```
Implement Phase 9: Sol's PE output (post text formula, fixed hashtags, AI label, Asia/Manila daily slot), the content calendar changes, and the PE export bundle. Add tests/peSocial.test.ts.
```

### Phase 10: Weekly batch (use plan mode)
```
Implement Phase 10: the Batch model plus Job.batchId and Job.episodeNumber (prisma migration), the "New week" flow in NewReelModal.tsx, batch-wide steps with batch gate views, queue limits (Vidu stays at 1), and the kanban batch swimlane. Run a 7-episode mock batch end to end.
```

### Phase 11: Budget
```
Implement Phase 11: cap 5000, monthly subscription ledger lines and a subscriptions band in BudgetCostsView.tsx, pricing rows marked verified:false, per-episode and per-batch estimates, Vidu credits as a unit, and what the 80% rule means in PE mode. Add tests/peBudget.test.ts.
```

### Phase 12: UI, docs, cleanup
```
Implement Phase 12: desk inspector tabs (PARTS, EDIT KIT, EXPORT CHECK), "Ep N · machine" labels, new gate door and waiting bubble, update README.md, docs/ARCHITECTURE.md and CHANGELOG.md. Put the old modes behind a Legacy toggle (do not delete them). Run the full test suite, typecheck and build.
```

---

## After each phase (your checklist)

1. `git diff --stat`: does it touch only what the phase said?
2. `npm.cmd run typecheck` and `npm.cmd test`
3. `npm.cmd run dev`, then run one mock PE job through the part you just built
4. Commit: `git add -A && git commit -m "Phase N: <title>"`

## Before Phase 12's live run

Set the real keys in `.env` yourself (Claude Code should never see them), set `MOCK_MODE=false`, and run one real episode on a cheap machine. Check the Vidu model id and image prices against the providers' current pages first; the plan marks them as unverified.

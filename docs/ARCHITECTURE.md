# Pixel-Art Office — System Architecture

**Pixel-Art Office** is an AI-powered faceless reel studio designed as a living, pixel-art office simulation. An automated pipeline orchestrates 8 specialized AI employees who produce high-quality 9:16 vertical video explainers with human-in-the-loop governance gates, strict cost tracking, and resilient offline/mock fallbacks.

---

## 0. Pocket Engineer pipeline (default mode)

The default brief mode is `pocket-engineer`: one everyday machine per episode, a 55-60 s vertical 3D cutaway reel, 10 shots, about 130 words. The legacy `standard` and `build-up` modes below are unchanged and still selectable (collapsed under "Legacy modes" in the New Reel dialog). New code lives in `src/server/pipeline/pocketEngineer/`; `stateMachine.ts` only calls into it.

```mermaid
stateDiagram-v2
    [*] --> BRIEFED: Pip picks the machine (60-day rule)
    BRIEFED --> SCRIPTING: Sam writes 10 shots + narration sync check
    SCRIPTING --> SCRIPT_REVIEW: Gate 1 (shot table, Images used)
    SCRIPT_REVIEW --> ANATOMY: approved
    ANATOMY --> ART_PLANNING: Dan's parts sheet
    ART_PLANNING --> ILLUSTRATING: prompts (master style + shot + avoid line), lint
    ILLUSTRATING --> KEYFRAME_REVIEW: Mia's ~16 stills, automated image review, Gate 2
    KEYFRAME_REVIEW --> ANIMATING: approved
    ANIMATING --> CLIP_REVIEW: Kai: hero clips only, 1 stricter retry, hard-cut fallback
    CLIP_REVIEW --> VOICING: approved
    VOICING --> EDITING: Vox: one take, shot timings
    EDITING --> AWAITING_EDIT: Eve: CapCut edit kit + animatic
    AWAITING_EDIT --> FINAL_REVIEW: CapCut export dropped, export QC
    FINAL_REVIEW --> SOCIAL: Gate 3 approved
    SOCIAL --> READY_TO_POST: Sol: post text, AI label, daily slot, bundle
    READY_TO_POST --> DONE
    DONE --> [*]
```

- **Human gates:** Gate 1 `SCRIPT_REVIEW`, Gate 2 `KEYFRAME_REVIEW`, `CLIP_REVIEW`, Gate 3 `FINAL_REVIEW` (the CapCut export). `AWAITING_EDIT` is a wait for you, not a gate. The pixel floor has three doors, so the clip gate lights the Gate 2 door.
- **No fallbacks that change the look or the voice:** Veo / Ken Burns are not used for clips (the fallback is a free CapCut hard cut) and there is no Gemini TTS fallback (one ElevenLabs voice, always).
- **Weekly batch:** Sunday, Pip proposes 10 machines and you pick 7. Each step (Plans, Stills, Clips, Voice + edit kit, Schedule) is a batch action that starts or resumes every job that is ready for it. Vidu clips run one job at a time; the schedule step runs in episode order so the daily slots are in order. Batches live in the `Setting` table (`pe_batches`), no migration needed.
- **Budget:** cap PHP 5,000 per month including the fixed subscription lines (CapCut, ElevenLabs Starter, optional Gemini), booked on the 1st (Manila). Vidu is tracked in credits (about 18 per 720p clip). At 80% the "draft tier" means no 1080p Vidu and no clip retries.
- **Files:** the job folder under `DATA_DIR/jobs/<id>` holds the working copies; `PE_OUTPUT_ROOT\Episode N <machine>\` holds `images`, `animated clips`, `voiceover`, `Final Output`, the edit sheet, the checklist, `post.txt` and `post-pack.zip`.

---

## 1. Pipeline State Machine & Human Gates

The pipeline progresses sequentially through 8 employee desks separated by 3 human approval gates.

```mermaid
stateDiagram-v2
    [*] --> BRIEFED: Create Reel
    BRIEFED --> SCRIPTING: Pip (Producer)
    SCRIPTING --> SCRIPT_REVIEW: Sam (Scriptwriter)
    
    state "Gate 1: Script Review" as SCRIPT_REVIEW {
        [*] --> Gate1_Wait
        Gate1_Wait --> Gate1_Approve: APPROVE
        Gate1_Wait --> SCRIPTING: REQUEST CHANGES (note)
        Gate1_Wait --> [*]: REJECT (Cancelled)
    }
    
    SCRIPT_REVIEW --> ART_PLANNING: Gate 1 Approved
    ART_PLANNING --> ILLUSTRATING: Dan (Art Director)
    ILLUSTRATING --> KEYFRAME_REVIEW: Mia (Illustrator)
    
    state "Gate 2: Keyframe Review" as KEYFRAME_REVIEW {
        [*] --> Gate2_Wait
        Gate2_Wait --> Gate2_Approve: APPROVE
        Gate2_Wait --> ILLUSTRATING: Reroll Keyframe / REQUEST CHANGES
        Gate2_Wait --> [*]: REJECT (Cancelled)
    }
    
    KEYFRAME_REVIEW --> VOICING: Gate 2 Approved
    VOICING --> ANIMATING: Vox (Voice Actor)
    ANIMATING --> EDITING: Kai (Animator)
    EDITING --> FINAL_REVIEW: Eve (Editor QC Checklist)
    
    state "Gate 3: Final Cut Review" as FINAL_REVIEW {
        [*] --> Gate3_Wait
        Gate3_Wait --> Gate3_Approve: APPROVE
        Gate3_Wait --> SCRIPTING: ROUTE TO SCRIPT
        Gate3_Wait --> ILLUSTRATING: ROUTE TO KEYFRAMES
        Gate3_Wait --> VOICING: ROUTE TO VOICE
        Gate3_Wait --> ANIMATING: ROUTE TO SHOTS
        Gate3_Wait --> [*]: REJECT (Cancelled)
    }
    
    FINAL_REVIEW --> SOCIAL: Gate 3 Approved
    SOCIAL --> READY_TO_POST: Sol (Social Manager)
    READY_TO_POST --> DONE: Export Bundle Ready
    DONE --> [*]

    state PAUSED_BUDGET {
        [*] --> BudgetLock: Cap Reached (₱5,000 / 80%)
        BudgetLock --> [*]: Resume with Draft Tier / Raise Cap
    }
    
    SCRIPTING --> PAUSED_BUDGET: Budget Check Failed
    ILLUSTRATING --> PAUSED_BUDGET: Budget Check Failed
    VOICING --> PAUSED_BUDGET: Budget Check Failed
    ANIMATING --> PAUSED_BUDGET: Budget Check Failed
```

---

## 2. The 8 AI Employees & Desk Stations

| Role Key | Name | Desk Code | Station Title | Primary Provider Stack | Responsibility |
|---|---|---|---|---|---|
| `producer` | **Pip** | `PRO` | Producer | Gemini Text / Offline Fixture | Parses topic brief, generates target pacing & scene breakdown |
| `scriptwriter` | **Sam** | `SCR` | Scriptwriter | Gemini Text / Offline Fixture | Crafts 5-beat narration hook, body, and punchy CTA |
| `artDirector` | **Dan** | `DIR` | Art Director | Gemini Text / Style Bible | Enforces visual aesthetic, palette, lighting, and camera moves |
| `illustrator` | **Mia** | `ILL` | Illustrator | Gemini 2.5 Flash Image / SVG Mock | Renders 1080×1920 vertical keyframes (K0–K4) |
| `animator` | **Kai** | `ANI` | Animator | Vidu Q2 / Veo 2 / Ken Burns | Assembles camera motion clips per beat pair (K0→K1...) |
| `voiceActor` | **Vox** | `VOX` | Voice Actor | ElevenLabs / Gemini TTS / FFmpeg | Synthesizes 44.1kHz speech with precise word timestamps |
| `editor` | **Eve** | `EDI` | Editor | FFmpeg-static (`loudnorm`) | Burns safe captions, mixes audio at -16 LUFS, runs automated QC |
| `socialManager` | **Sol** | `SOC` | Social Manager | Gemini Text / Mock Fixtures | Formats platform-specific packages (TikTok, IG, YouTube, FB) |
| *(mascot)* | **Ivo** | `COST` | Cost Controller | Internal Accounting Engine | Audits expenses, LedgerEntry records, enforces monthly cap |

---

## 3. Provider Resolution & Fallback Hierarchy

Every stage is wrapped in automatic exponential backoff retry (`withProviderRetry`) and tier degradation:

```mermaid
flowchart TD
    subgraph Image_Generation [Mia: Keyframe Generation]
        IMG_ENV{MOCK_MODE?}
        IMG_ENV -->|true| IMG_MOCK[Offline SVG / Canvas Renderer]
        IMG_ENV -->|false| IMG_REAL[Gemini 2.5 Flash Image]
        IMG_REAL -->|429 / 5xx / Timeout| IMG_RETRY[withProviderRetry: 3 attempts]
        IMG_RETRY -->|Exhausted| IMG_FALLBACK[Offline Canvas Fallback]
    end

    subgraph Voice_Synthesis [Vox: Narration & Captions]
        VOX_ENV{MOCK_MODE?}
        VOX_ENV -->|true| VOX_MOCK[FFmpeg Synthetic Tone + Estimated Word Timing]
        VOX_ENV -->|false| VOX_EL[ElevenLabs eleven_multilingual_v2 with timestamps]
        VOX_EL -->|Unset / Fail / 80% Draft| VOX_GEM[Gemini 2.5 Flash TTS]
        VOX_GEM -->|Fail| VOX_MOCK
    end

    subgraph Video_Assembly [Kai: Shot Generation]
        VID_ENV{MOCK_MODE?}
        VID_ENV -->|true| VID_KEN[Ken Burns Pan/Zoom via FFmpeg - ₱0]
        VID_ENV -->|false| VID_VIDU[Vidu Q2 Start-End Frame]
        VID_VIDU -->|Unset / Fail / 80% Draft| VID_VEO[Veo 2 Image-to-Video]
        VID_VEO -->|Fail / Budget Cap| VID_KEN
    end
```

---

## 4. Cache Architecture & Idempotency

1. **Content-Addressed Hashing**:
   - Every `StageRun` computes an `inputHash` based on prompt, model parameters, seed, and input dependencies.
   - If an approved result already exists in `StageRun` where `status == "done"`, the step completes instantly with `cached: true` at **₱0 spend**.
2. **Keyframe Reroll**:
   - When a specific keyframe (e.g. K2) is regenerated, only K2 is re-rendered; existing keyframes K0, K1, K3, K4 remain cached.
3. **Shot Invalidation**:
   - Only adjacent shots that rely on modified keyframes (e.g. S1: K1→K2 and S2: K2→K3) invalidate their clip cache; unaffected shots retain their generated MP4 clips.
4. **Cache Management**:
   - Settings page exposes disk storage stats and a single-click "Clear Cache" button (with confirmation) that resets cached `outputJson` while preserving job audit records.

---

## 5. Budget Engine & Cost Reconciliation

1. **Calendar Month (Asia/Manila UTC+8)**:
   - Spend is aggregated from `LedgerEntry` rows where `createdAt` falls inside the current calendar month in the `Asia/Manila` timezone.
   - Resets automatically at `00:00:00` on the 1st of each month Manila time.
2. **Thresholds & Controls**:
   - **80% Warning**: Triggers amber office lighting tint and enables automatic switch to draft tiers (Ken Burns video, Gemini TTS).
   - **100% Hard Stop**: Halts execution before incurring provider expense and transitions job state to `PAUSED_BUDGET`.
   - **Per-Reel Soft Cap (₱200)**: Flags pre-flight estimates exceeding the per-reel cap.
3. **Audit Log**:
   - Cap adjustments are logged to `Setting` (`budget_cap_audit_log`) with timestamp, previous cap, new cap, and justification note.

---

## 6. Real-Time SSE Architecture

The client communicates with the server via Server-Sent Events (`/api/events`):

| Event | Payload | Purpose |
|---|---|---|
| `stage:start` | `{ jobId, stage, employeeId }` | Employee changes state to `working`, walks to desk |
| `stage:progress` | `{ jobId, stage, percent, msg }` | Live progress bar updates |
| `stage:end` | `{ jobId, stage, output, costPhp }` | Desk displays output, toast notification fires |
| `courier:handoff`| `{ jobId, fromRole, toRole }` | Animated office courier carries folder to next station |
| `gate:waiting` | `{ jobId, gate, responsibleRole }` | Sliding gate door shuts, Gate Review panel docks |
| `job:done` | `{ jobId, exportUrl }` | Final fanfare, export zip download ready |
| `job:error` | `{ jobId, error }` | Friendly error banner displays with Retry action |
| `budget:updated` | `{ mtdPhp, capPhp, forecastPhp }` | Top-bar meter and office lighting smoothly update |

*Reconnection:* The client implements exponential backoff reconnection with state resynchronization on reconnect.

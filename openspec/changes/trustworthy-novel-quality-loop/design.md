## Context

The existing seven-stage pipeline already produces a structured review and a revised chapter, but its post-revision gate is primarily deterministic. It can therefore report zero blocking findings after punctuation and template-word cleanup while major review findings remain semantically unresolved. The generic score is also optimized for broad text and article signals, so a structurally broken novel chapter can still receive a reassuring numeric total.

The repository is a local Node.js application with a server-owned pipeline store, JSON chapter metadata, an additive browser UI, and a very dirty working tree containing prior user changes. The implementation must preserve current pipeline provenance, project isolation, restart recovery, legacy engines, and unrelated modifications. The author requires recoverable saves on every outcome, a clear publication-readiness label, project-defined style support, and a connected-prose default that discourages dense runs of tiny sentences.

## Goals / Non-Goals

**Goals:**

- Make semantic review findings enforceable and evidence-backed after revision.
- Bound automatic prose rewriting to two complete revision passes.
- Separate file-save success from publication readiness.
- Replace the authoritative single novel score with three legible quality results.
- Detect excessive short-sentence fragmentation according to an explicit rhythm profile.
- Persist and render enough evidence for a solo author to make the final editorial decision.
- Keep all new persisted fields additive and legacy-safe.
- Fail closed on malformed numeric verifier scores and on ambiguous rhythm exceptions.
- Keep locally stored API credentials private to the current OS user and prevent cross-site framing of the studio UI.
- Preserve keyboard and screen-reader context when native selects are replaced by custom controls.

**Non-Goals:**

- Connecting to Fanqie, Qidian, or other publishing accounts and reader analytics.
- Building the later golden-three-chapter, title experiment, character voiceprint, or full chapter-tree editor subsystems.
- Guaranteeing literary quality solely from model scores.
- Replacing the seven-stage pipeline or removing legacy novel engines.
- Reformatting or refactoring unrelated dirty-worktree code.

## Decisions

### Named opening chapter heading measurement (2026-10-23)

The live Deepseek revision began with `第1章 值班室`, which measurement v3 counted as a micro-sentence. Version 4 also excludes a named chapter/section/volume label only on the first nonempty line, with whitespace separating its bounded title and no sentence punctuation. Preserve source line numbers and count similar prose within the body normally. Existing bare labels and Markdown headings retain their rules. Historical assessments stay unchanged; remeasurements are separate evidence, not new live results or automatic acceptance.

### Local fallback length coverage (2026-10-23)

The real Agnes run produced an 1186-character draft against a 960-character maximum, then invalid model review caused the local fallback to omit the overlength defect. Apply the existing target-length calculation symmetrically: short and long drafts each receive a repairable major length issue. For overlong drafts, request compression within the existing range while preserving handoffs, knowledge changes and the planned ending. Keep the existing correction allowance, quality gates and model-call count. This patch changes fallback review content only; independent live processes retain their startup code version.

### Live continuation regression amendment (2026-10-20)

The real three-chapter check reproduced a short revision being extended from roughly 600 to 2009 characters against an 800-character target. Before merging each automatic pipeline continuation, measure the assembled candidate with the existing target policy. If it exceeds the maximum, retain the original prose, expose the rejected addition and length warning in additive length-control metadata, and stop that continuation loop. Do not truncate the response or erase the remaining underlength defect. Existing review and bounded revision remain responsible for repair. Continuation instructions must preserve the planned chapter ending instead of unconditionally requesting new scenes. Explicit whole empty conflict values (`无` or `none`, optionally sentence punctuation) are not hard conflicts; longer descriptions, including ones beginning with `无`, retain existing blocking behavior.

### Blind reader review amendment (batch 3, 2026-09-09)

The desktop server enables a separate, stateless reader call for every revision assessment and manual re-verification. Its prompt contains fixed reading criteria and only the current chapter prose: no outline, draft, memory, sample, previous scores or issue ledger. It reports evidence-backed reading friction (unnatural prose, redundant explanation, broken local causality, repetitive pauses, weak payoff), not cross-chapter canon violations. One JSON correction retry is allowed. Low-level library callers remain compatible through the explicit `readerReview` option; both production server entry points enable it.

Reader findings receive stable B identifiers and source `reader`. They join the existing issue ledger and second-pass repair, and carried B findings must be addressed by the semantic verifier on subsequent assessments. A fresh reader finding reopens a matching issue rather than disappearing behind a semantic pass. The independent call never sees prior findings. Reader failure preserves prose, makes readiness fail closed and retryable, and alone does not trigger pointless prose rewriting. Persist the reader summary/validity/attempts additively and show them in the existing quality card. At most one reader call plus one format retry per assessed revision; retain two prose passes. No new stage or separate model configuration is introduced.

### Relevant historical memory amendment (batch 2, 2026-09-09)

Add deterministic lexical retrieval over the current project's `.writing-studio/memory` settlement files. Query with the current chapter outline plus brief. Chinese bigrams and Latin words, weighted by document frequency, support names without external dependencies. This is lexical relevance, not semantic understanding. Keep files authoritative, add no persistent index or model calls. Read at most 500 files, 128 KiB per file and 8 MiB total; report reached limits. Exclude unknown/current/future chapters, split source text into bounded passages with file/chapter/line references, deduplicate excerpts and return at most six. Current canon wins over summaries; conflicting evidence remains visible for review. Pass dynamic evidence to drafting, continuation, review, repair and semantic re-verification, but never to settlement as new chapter facts. Missing memory stays empty.

### Sample calibration and scene repair amendment (2026-09-09)

Reuse project style/sample loading and the existing two-pass revision budget. Shared calibration guidance explains narrative distance, action/perception/causality, interiority, dialogue, and restrained emphasis. A generic contrast example is explicitly instructional, never project canon or an approved sample. Project anchors take precedence over this example; selected rhythm limits still apply. No new model call or provider-cache feature is introduced.

For the optional second revision, uniquely located current-text issue evidence selects a scene fragment consisting of affected prose paragraphs plus one adjacent paragraph on each side. Overlapping fragments merge. These are evidence windows, not inferred semantic scene boundaries. Only fully localized issues with no global quality reasons use this path; ambiguous evidence, whole-chapter coverage, length/rhythm/score/global defects retain the existing complete-revision path. The model returns strict JSON replacements keyed by server-assigned fragment IDs. The server rejects missing/duplicate/unknown IDs, empty replacements and stale plans, applies edits atomically, and preserves all text outside the windows byte-for-byte. Invalid output preserves the previous revision and assessment, records a warning, and never falls back to an unvalidated full rewrite. The assembled chapter receives existing output validation and complete semantic/rhythm verification.

### Rhythm enforcement amendment (2026-09-09)

Connected mode measures sentences and paragraphs of up to 29 visible characters as short. Other profiles retain the 18-character boundary. Only one isolated short-paragraph pair per chapter may be exempted. Shared explicit instructions govern generation, continuation, verification, and targeted repair, taking precedence over cinematic fragment guidance. Deterministic rhythm failure may trigger the second bounded revision even when semantic verification is unavailable. A final rhythm failure is retained as `needs_work` and sets the revision/pipeline to `blocked`, stopping settlement and automatic serial progression; optional draft saving happens before this state transition. Other non-rhythm quality failures retain their existing save and progression behavior.

### 1. Keep semantic verification inside the revision stage

The revision stage will own an internal subflow: first revision, deterministic inspection, semantic verification, optional targeted second revision, final inspection, and final semantic verification. This preserves the public seven-stage state machine and avoids migration of existing stage order, UI progress, and restart behavior.

Alternative considered: add an eighth `verification` stage. That would make progress visually explicit but would change persisted stage schemas, predecessor chains, tests, and recovery logic for little author-facing value.

### 2. Introduce a focused quality-verification module

A new `novel-quality-verification.mjs` module will contain pure schema and policy functions plus prompt builders:

- normalize review issues and assign `R` identifiers;
- build and validate semantic verifier output;
- validate that claimed resolution evidence occurs in the revised text;
- normalize new verifier issues with `V` identifiers;
- build a targeted second-revision prompt;
- compute publication assessment from semantic and deterministic evidence.

`novel-pipeline.mjs` will orchestrate model calls and persistence but will not absorb the full quality policy. This boundary keeps the policy directly unit-testable.

Alternative considered: add all logic to `novel-pipeline.mjs`. It is faster initially but would deepen an already broad orchestration module and make schema behavior harder to test independently.

### 3. Treat model output as evidence input, not authority

The semantic verifier will return strict JSON containing per-issue states, revised evidence, remaining problems, new issues, editorial dimensions, retention dimensions, and concise next actions. The server will assign identifiers, validate enums and numeric ranges, confirm resolved evidence against normalized prose, and compute status itself.

One verifier format-correction retry is allowed because it does not rewrite prose. If validation still fails, the chapter becomes `needs_work` with a retryable reason. Aggregate scores never override unresolved major issues.

Alternative considered: ask the revision model to declare its own fixes. This is cheaper but repeats the current self-certification failure.

### 4. Limit complete prose revisions to two

The existing repeated deterministic repair loop will be replaced for the revision stage by one unified optional second pass. That targeted pass receives unresolved semantic issues and current deterministic findings together. After the second pass, the system verifies and stops even if issues remain.

This design bounds cost and prevents serial model rewrites from drifting away from approved canon. Verifier formatting retries do not count as prose revision passes.

### 5. Compute publication readiness from a transparent conjunction

The canonical assessment will live at `pipeline.stages.revision.publicationAssessment` and be copied into chapter metadata when saved. Version 1 contains:

- `status`: `publish_ready`, `needs_work`, or `unassessed`;
- `reasonCodes` and `assessedAt`;
- `scores`: `formatHealth`, `editorialQuality`, `retentionPotential`;
- length and rhythm metric snapshots;
- normalized issue ledger and verification summary;
- revision and verification attempt counts.

`publish_ready` requires every user-approved gate. Scores are bounded to 0-100 but are only two terms in the conjunction. Save operations accept all statuses.

Alternative considered: a weighted total score. It is simpler to display but can hide a fatal continuity error behind strong prose mechanics.

### 6. Extend deterministic prose inspection with rhythm metrics

`novel-prose-quality.mjs` will classify lines and sentences before computing narrative rhythm. Headings are ignored. Predominantly quoted dialogue, verse-like lines, and recognized system/interface messages are reported separately. The connected profile uses the approved 18-character short sentence, 8-character micro-sentence, 25%, 8%, and three-paragraph-run limits. Small samples will be marked insufficient rather than failed.

Balanced and punchy profiles will have explicit, more permissive constants in the same module. Extreme fragmentation within any selected profile still yields a major issue. Semantic verification may recognize a localized climax exception, but the server keeps the raw metrics visible.

Alternative considered: let the model decide all rhythm. This handles nuance but produces unstable metrics and cannot support deterministic regressions.

### 7. Add a minimal author-facing rhythm control and quality card

The serial control panel will gain a prose rhythm selector defaulting to connected prose. The current result and score areas will render the server assessment: publication badge, three results, rhythm measurements, and expandable issue entries. This change reuses the existing interface instead of creating a new editor subsystem.

The UI will offer semantic re-verification only for retryable verifier failures. A dedicated additive server route will reverify the stored final revision without generating new prose.

Alternative considered: redesign the entire author editor now. It would delay the quality fix and overlap later chapter-tree and diff-review work.

### 8. Preserve legacy and project isolation behavior

New fields are additive. Missing rhythm profiles normalize to connected for new runs but legacy stored results display unassessed rather than being retroactively judged. Re-verification routes will use the same pipeline/project identity and source-provenance checks as existing pipeline actions. No automatic migration rewrites existing JSON files.

### 9. Fail closed on verifier score and verse-classification ambiguity

Verifier scores are valid only when the raw model value is a finite number within 0-100. Values outside that range invalidate the verifier response and enter the existing format-correction/fail-closed path; they are never clamped into a publishable score.

Short lines are measured as narrative by default. The deterministic verse exception requires explicit verse structure rather than merely two consecutive short lines, so ordinary single-newline web-novel fragments cannot become an insufficient sample. Dialogue, headings, system messages, and purposefully marked verse remain excluded.

### 10. Harden local secrets, framing, and replacement selects

The server will apply current-user-only file permissions whenever the model configuration is written and will harden an existing configuration at startup. On POSIX this means mode `0600`; on Windows the inherited ACL is removed and full control is retained only for the current user and SYSTEM. A failure to secure the file is surfaced rather than silently accepted.

Every response will include anti-framing and conservative local-app headers, including a Content Security Policy with `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and the existing `nosniff` protection. The policy keeps the current self-hosted scripts and approved Google Fonts styles working.

When a native select is replaced, the visible trigger will expose both the field label and selected value as its accessible name while retaining keyboard listbox behavior.

## Risks / Trade-offs

- **[Risk] A semantic verifier can still miss a defect or over-score prose.** → Require issue-level evidence, validate evidence against the final text, retain deterministic gates, and expose all results instead of claiming certainty.
- **[Risk] One extra verifier call increases cost and latency.** → Use one independent call by default and invoke the second prose pass plus final verifier only when the first assessment fails actionable gates.
- **[Risk] Deterministic short-sentence thresholds can misread intentional style.** → Separate dialogue and special-form lines, support three explicit profiles, require enough narrative material, and retain semantic climax exceptions with visible raw metrics.
- **[Risk] A targeted second revision can introduce new defects.** → Re-run both deterministic inspection and full semantic verification, including new-issue discovery, after the second pass.
- **[Risk] Existing callers expect the generic total score.** → Keep generic article scoring compatible; novel pipeline UI uses the additive three-result assessment and labels legacy scores as non-authoritative.
- **[Risk] Dirty-worktree overlap can overwrite user changes.** → Patch only the quality, pipeline, save metadata, route, UI, and focused tests required by this change; inspect every overlapping hunk before editing.
- **[Risk] Windows permission hardening can lock out the application if the user identity is resolved incorrectly.** → Grant the current user and SYSTEM explicitly, verify the resulting ACL in a temporary-file integration test, and never remove user data when cleanup intent is unknown.
- **[Risk] A strict Content Security Policy can break existing inline styling or remote fonts.** → Permit only the current inline-style requirement and the two Google Fonts origins, then verify the real page has no console or resource errors.

## Migration Plan

1. Add pure quality-verification and rhythm policy functions with fixture tests.
2. Integrate them additively into revision execution and pipeline persistence.
3. Copy assessment metadata during chapter save while accepting absent fields.
4. Add the re-verification route and author-facing rendering.
5. Run focused tests, the complete Node suite, Python suites affected by shared fixtures, and a real-browser smoke test.

Rollback consists of ignoring the additive `publicationAssessment` and rhythm fields and restoring the prior revision orchestration. Existing prose and legacy metadata remain readable because no destructive migration is performed.

## Open Questions

None. The author approved saving all outcomes, the three result categories, the publication thresholds, a maximum of two prose revision passes, and connected prose as the default rhythm profile.

### Audit amendment: issue revision baselines
V/B findings retain a server-owned SHA-256 fingerprint of normalized prose when reported unresolved. Resolution requires a different normalized revision for major findings in addition to existing evidence validation. Missing legacy baselines fail closed and are established during re-verification; no historic files are migrated. Failed semantic requests preserve an existing baseline so an interrupted verification cannot erase a real repair. New semantic findings must cite located normalized prose or enter the bounded format-correction path.

### Character and knowledge state amendment
Extend settlement with optional characterStates (character, aspect, value, evidence) and knowledgeStates (character, fact, status known/unknown, evidence). Missing arrays remain compatible with historic records. Validate bounded records against the final revision before saving. The existing bounded memory scan supplies all earlier structured records independently of lexical relevance. Each key uses the latest source chapter; same-chapter conflicts stay visible. Source chapter determines availability from the next chapter, never model-provided future dates. Missing entries are unspecified, not unknown. Knowledge records are actor-specific constraints, including an optional reader actor; they do not provide physical prompt isolation by POV. This first increment does not infer intra-chapter timing or migrate old prose. Share the existing dynamic memory suffix, including continuation and manual semantic review; keep independent reader review prose-only. No new model call or persistent index.

### State budget correction (2026-09-17)
Order state groups by knowledge constraints first, then conflicts within each type, then descending source chapter and stable key. Retain whole conflict groups. An oversized group is omitted with the existing explicit budget notice; continue considering later groups. Count the serialized conflict flag and newline in the 16000-character record budget. This fixes state starvation without increasing model calls or context limits.

### Critical factual progression amendment (2026-09-19)
After bounded revision, unresolved or partially resolved major findings in continuity, character or causality stop revision progression using the existing blocked state. This supersedes the earlier non-rhythm progression policy for these categories only. Categories are deliberately explicit: the current issue schema cannot reliably distinguish factual character-state errors from other major character defects. Minor findings and style/pacing suggestions retain existing behavior. Save the final draft before applying the progression gate. Keep the full assessment and readable issue IDs, preserve normal retry, and allow progression once critical findings resolve. No extra model call or automatic historic pipeline migration.

### Retry and re-verification amendment (2026-09-19)
Revision retries consume the prior same-provenance revision text and issue ledger; V/B identifiers and fingerprints survive into the first verification of the retry and subsequent bounded repair. Completion and manual re-verification share the same quality-block calculation. Before settlement, new quality blockers pause progression; cleared quality blockers release only their own block, preserving unrelated conflicts and explicit stop requests. Already settled histories receive assessment updates only, without retroactive settlement deletion or restart. Dynamic retry material follows stable prompt instructions and adds no model calls.
### Scene acceptance and sample benchmark (2026-09-19)

New outline executions emit a chapter summary and 1–12 scenes with goal, motivation, conflict, choice and outcome. The server owns stable sequential scene IDs. Ordinary historical free-text outlines remain usable without claiming scene acceptance. A stored structured plan with invalid fields fails closed.

The existing semantic verifier returns one evidence-backed result per planned scene. Fulfilled scenes identify an actual change; partial/missing scenes identify what is absent. Quiet relationship or knowledge changes count as valid outcomes. Exact quotations are checked deterministically; their literary relevance remains a model judgment. Invalid/missing results use the existing single format correction, then block progression. Incomplete coverage enters the existing second revision budget, then blocks settlement while preserving prose. Manual re-verification uses the same gate. No separate scene-review model call is added.

An independent CLI generates two fixed original Chinese cases using explicit versioned baseline and scene-guided candidate prompts, one response each, the same selected model/parameters, no provider failover or automatic revision. This isolates the prompt intervention; it is not an end-to-end pipeline benchmark. It records prompt/case hashes, model settings, call counts and latency; unavailable token/cost data stay null. Anonymous A/B HTML supports human ratings and exports; condition mappings are stored separately. Dry-run is the default, live mode is explicit. Two pairs provide a smoke comparison, not proof of literary improvement.

### Rhythm measurement and repair evidence amendment (2026-09-21)
Measure narration in mixed lines separately from balanced quoted utterances. Preserve narration between quotes and ordinary inline quoted terms. Unmatched quotes remain measurable rather than hiding the remainder. Speech-attribution-only fragments next to masked utterances do not count as independent narrative beats. This is a conservative text heuristic, not semantic dialogue recognition. Keep existing thresholds and the one-pair exception. Add a bounded set of original source excerpts with line numbers to rhythm findings. Pass real length status into targeted repair so the model sees current size and the same lower/upper bounds enforced by the server. Expansion must develop existing choices, actions and consequences without new events or repetitive padding.

Benchmark failure records contain only allowlisted categories and validated numeric HTTP status. Raw messages, endpoints and credentials are excluded. Keep original prompt versions stable. Recompute old text metrics under the corrected detector, recording the measurement revision separately; do not present changed measurements as improved writing. A bounded production-prompt repair smoke test uses the saved original text and selected model without modifying an existing novel or silently switching providers.

### API transport diagnosis amendment (2026-09-22)
Compare short and production-repair prompts on the same selected API using JSON and SSE, without retries or failover, before selecting a transport change. A successful connection check must contain usable final text under the same rules as generation; reasoning-only, whitespace-only and missing choices are failures. HTTP 524 must be reported as upstream response timeout with actionable advice, without echoing its raw error page. Preserve existing prompts, response-cache behavior and model settings. If SSE is adopted, a truncated stream must never be returned as a successful full chapter, and the existing timeout must cover headers and body consumption.

The long JSON probe reproduced HTTP 524 at 125.8 seconds. SSE delivered headers in 2.2 seconds and stayed open until the 180-second diagnostic cap. Add opt-in SSE consumption to the shared adapter, with existing JSON response compatibility and no transport retry. Long novel pipeline and re-verification calls will request streaming after bounded live validation, keeping their 600-second/16000-token budgets. Parse UTF-8 SSE incrementally, ignore reasoning and other choices, require a normal finish plus DONE, stop reading at DONE, bound response size, and cancel on error or timeout. Keep the UI's complete-result contract and existing quality gates. An explicit truncated generation finish must fail rather than become a completed novel response.

### Paired editorial evidence amendment (2026-09-22)
Use the existing semantic and independent reader calls to distinguish redundant description/explanation, repeated actions without a state transition, and supported character-expression problems. Preserve necessary naming, motif development, natural short dialogue and intentional changes in a character's willingness to speak. Reader review remains prose-only; project voice constraints belong to semantic review and repair. No new generation or verification call is introduced in production.

Issues may carry optional relatedEvidence with up to three nonempty exact quotations of at most 500 characters each. Each quotation must occur in the same reviewed prose and differ from the primary quotation and other related quotations; use contextual quotes to distinguish repeated wording. Invalid supplied evidence invokes existing correction/failure behavior. Old records omitting the field remain valid. Preserve accepted quotes through R/V/B ledgers and issue reopening. A local repair plan must include every supplied evidence location and fall back to whole-text repair if any anchor is stale or ambiguous. Show associated quotes escaped in the existing quality card. No word-count ban, automatic repetition score, additional quality gate or automatic historic re-review.

The first live post-repair semantic review returned scores of 8 on an unspecified scale. Explicitly state the existing 0–100 scale in the stable verification instructions; do not infer a different scale, rescale stored numbers or relax thresholds. Preserve that first result as recorded and use clarified instructions only on subsequent calls.

### Sequential validation and truthful labels (2026-09-22)
Label publish_ready as 自动检查通过 and show the number of unresolved or partially resolved findings in its quality summary. State that this is an automatic threshold result, not human editorial acceptance. Preserve enum values, thresholds, export semantics and existing issue evidence. Empty historical assessments stay unassessed.

A diagnostic CLI defaults to dry-run. Live mode creates a new isolated project and pipeline store, runs three original 800-character chapters through the existing seven-stage executor and automatic runner, persists settlement before starting the next chapter and uses real memory retrieval. Keep reader review enabled, existing correction/continuation/repair limits, and a frozen selected model without failover. Cap the experiment at 48 requests and 60 minutes, including any existing internal correction calls. Stop on failed/blocked stages, exhausted budgets or failed settlement persistence; never seed invented successful memories or skip ahead. Save per-call prompts, output, hashes, safe failures and elapsed time plus per-stage memory context and pipeline states. Token/cost unavailable values remain null. Record model observations separately from literal retrieval coverage and human judgment; an interrupted first chapter does not establish cross-chapter success.

The live second revision exposed measurementVersion 2 counting a standalone 第1章 as a narrative micro-sentence. Exclude unambiguous standalone Chinese chapter/section/volume labels, including Chinese and full-width numerals, while retaining sentences that merely mention chapters. Record measurementVersion 3, preserve source line numbers and all thresholds, and remeasure the unchanged sample separately without rewriting historical assessment results. Actual underlength remains a defect.
### Targeted repair length regression protection (2026-09-23)

Before spending verification calls on a targeted repair, compare its Unicode character count with the current assessed prose and target bounds. Reject a candidate below min(previous length, minimum) or above max(previous length, maximum). This allows improvement of already out-of-range text but prevents new or increased length defects. Keep the prior prose and its matching assessment; retain the rejected candidate, length and reason in qualityGate and show the existing warning. Do not spend another prose pass or claim the old semantic defects were fixed. Local prompts supply the immutable outside character count and aggregate replacement interval, including untouched separators. Do not impose arbitrary per-scene quotas. Reviewer fixes are proposals subordinate to canon and established causal/knowledge constraints. Scene evidence guidance requests a short contiguous quote, without weakening exact matching. No claim of real-model or cross-chapter improvement follows from deterministic tests alone.
### Precise repair and transport observation (2026-09-23)

Evidence windows can cover nearly the whole chapter (760 of 767 characters in the failed sample). Keep those windows as allowed context, but request sceneEdits containing exact original/replacement edits rather than forcing every unchanged sentence to be regenerated. Apply all edits against the original window, reject ambiguous, missing or overlapping anchors and mixed schemas atomically; an empty edits array preserves an unchanged window. Continue accepting legacy whole-window replacements. Preserve current generation limits and post-merge checks. Prompts target the requested length rather than its lower bound and preserve coherent sentence structure during deletion. This limits regenerated prose to addressed spans; returning exact anchors may increase response size and does not guarantee lower provider latency.

Existing timeout records cannot locate the delay. Add an optional callback receiving only transport type, header/first-byte/first-text/total timing, byte/text counts and completion status, including failures. Never expose endpoint, credentials, body or internal reasoning. Callback errors cannot fail generation. Keep timeout, SSE terminal requirements and retry behavior unchanged. A bounded same-provider live call supplies evidence; do not claim an upstream timeout is fixed solely because diagnostic coverage improves.

### Resumable diagnostics and information-bearing prose (2026-09-24)

Allow explicit same-directory resume only for cleanly stopped failed/budget-exhausted sequential checks. Validate original case/model/temperature, contiguous pipeline snapshots, completed-stage provenance and saved artifacts before mutation. Archive the previous report and pipelines without overwriting existing snapshots. Reuse the original project and successful stages; retry only the failed stage and stop again on the existing gates. Track per-attempt request/time limits alongside cumulative evidence; reject active, blocked, completed or inconsistent runs. An exclusive directory lock prevents duplicate runs. No recovery of ambiguous in-flight paid requests. New CLI cases explicitly define Lin He as female; old resumed cases preserve their original inputs and known limitations.

Keep stable versioned instructions before dynamic story context. Memory is a constraint on actions, not a state checklist to narrate. Repetition is justified by a changed goal, consequence or knowledge state, not word variety. After deletion, text within the allowed range need not be padded back to the target; genuine underlength can expand existing decisions and consequences only. Review newly introduced syntax/actor/sequence problems even when the original issue was addressed. No additional model calls, gates, automatic history rewrite or promise of upstream latency improvement.

### Independent reviews overlap (2026-09-25)

Start semantic verification first, then immediately start the existing prose-only reader call for the same immutable revision. Await both before assessment, settlement or optional repair; each retains its own single format correction allowance. Reader output never enters the semantic prompt. Failure of either keeps the existing fail-closed result while findings from the other remain available. Bound concurrency to these two independent review branches, with no additional request or provider failover. Diagnostic caps count requests as they start, including concurrent branches. Prioritize subject/actor/action-sequence checking in reader v4 before style repetition; retain literal evidence validation and do not claim deterministic grammar detection. Resume the old case unchanged and archive its previous report; mixed prompt versions and known old pronoun bias remain visible.

### Settlement identities and certainty (2026-09-27)

Supply bounded prior structured states to settlement for identity matching only, without historical passage excerpts. Evidence must still come from final current prose. Prefer exact existing fact/aspect names; an optional previousKey must resolve to a loaded prior state for the same character and state type, then is normalized to that stable name before storage. Never merge approximate names or different characters automatically. Preserve old files unchanged.

Add uncertain alongside known/unknown. Reject new known records whose quotes contain explicit conjecture cues; they must cite direct evidence or use uncertain. Conservatively project legacy conjectural known records as uncertain with a notice; this lexical guard is not semantic entailment verification. In settlement instructions distinguish chapter-end state from permanent prohibitions: a closed cabinet or unread letter may change through later actions. Reuse existing single correction, no new review/model stage or automatic historical migration.

### Direct evidence for unknown (2026-09-27)

Reject unknown when its quote contains no direct ignorance expression. Silence, not asking, looking away and not opening a letter do not by themselves establish a character's knowledge. Correction should omit an unsupported knowledge record and retain observable behavior elsewhere, not invent a quote or automatically relabel it known/uncertain. A conservative lexical detector recognizes direct ignorance phrases, excluding common idioms and negated ignorance; it is not complete actor/fact entailment analysis. Reading historical files excludes unsupported unknown rows from effective structured context with bounded notices and without changing files or discarding valid sibling rows. Older valid records remain usable. Implicit ignorance may need omission or a more direct quote; missing records never imply knowledge.

Keep rejected unknown identities separately as names-only hints for settlement, without status or evidence. Deduplicate by character and fact, retain the latest source chapter, omit identities already loaded as effective records, and cap the deterministic recent-first list at 16 hints / 2000 serialized characters. These hints permit previousKey matching but cannot establish knowledge. They do not enter the prose-generation state prompt. The post-live change is verified locally and must not be reported as part of the preceding frozen live run.

### Malformed historical rows (2026-10-19)

Historical reading validates the chapter envelope before reading either state collection. Validate each bounded array and each row independently: reject a malformed or oversized array as a whole, retaining the other collection, and reject malformed individual rows without discarding valid siblings. Do not create identity hints from malformed rows. Chapter mismatch still rejects the entire entry. Share the existing five-detail notice budget across structural and evidence errors, truncate identifiers to 200 characters and summarize additional notices by count. New settlement output retains strict whole-output validation; historical salvage never changes old files or relaxes generation gates.

### Chapter envelopes across memory consumers (2026-10-19)

Reject parseable JSON memory whose explicit internal chapter disagrees with its filename chapter, including invalid chapter types, before passage ranking and compatible highlight selection. Use the same chapter comparison as structured states. Keep original text and line offsets for accepted entries; retain legacy plain text and JSON without a chapter field for raw retrieval, without inventing structured states. Historical files remain unchanged. Bounded existing state notices report rejected envelopes. Stable prompt instructions and model request budgets remain unchanged. This is explicit metadata validation, not semantic detection of mislabeled prose or malformed JSON.

### Chapter checklist and comparative regressions (2026-10-19)

Compile a deterministic, bounded checklist for draft/review/revision from the same approved task, canon, predecessor artifacts, retrieved memories and project style already loaded by the pipeline. Do not add another model stage or infer new facts. Record source identifiers, selection reasons, hashes and input lengths; distinguish planned scene outcomes from historical knowledge. Render a bounded preview with explicit omission notices, leaving original constraints intact. Persist it as the initial-stage-input manifest, not as a claim to cover later correction, continuation or independent reader requests. Surface a collapsed preview with saved chapter output.

Reuse the existing benchmark runner and blind review: keep the original two cases and variants as defaults; add a separately selected three-case continuity suite comparing scene-guidance-v1 against context-checklist-v1. Both sides receive identical filtered history, constraints and parameters; only the checklist differs. Record human review criteria per case without putting answer keys or variant identities into the blind page. Allow selecting one case for bounded live checks. These are fixed-history chapter comparisons, not a fresh sequential run; retain the existing separate three-chapter diagnostic. No framework installation or upstream code copying.

### Serial save failure recovery (2026-10-23)

Validate enabled chapter auto-save destinations with the existing project-aware resolver before model work, retaining the final write-time guard. Record a generated stage result and trusted current provenance in the pipeline before persisting chapter files; mark it persistencePending until completion. If persistence fails, preserve prose, assessments, context and state ledger in the failed stage. A retry reuses only provenance-valid pending results, retries persistence and passes through the original completion and quality gates. Stops and project-owner changes retain their existing behavior. Do not treat a saved but quality-blocked chapter as completed or settled.

Store a corrected chapterSaveRoot as an operational pipeline override. Do not change inputSnapshot or its fingerprint: completed stages remain attributable to their original inputs. Retry accepts the current save-root form value only after project identity and job-idle checks, validates the new destination and then follows the existing exclusive runner. A failed legacy stage with no retained output must regenerate only that stage. Never invent its missing output or change another project's ownership. Terminal polling clears the busy flag before its final render and rejects responses belonging to a superseded task.

### Traceable transitions and live transport (2026-10-19)

Retain chapter memory files as the source of truth. Add optional worldStates (subject, aspect, value, evidence) independently of characterStates and actor-specific knowledgeStates. New settlement may supply occurredChapter for world/character states and learnedChapter for known knowledge, as positive integers no later than the recording chapter. Omission in new settlement defaults to the current chapter; unknown/uncertain have no learnedChapter. Historical records lacking these fields remain explicitly undated, rather than silently backfilled. Quotes must still occur in current final prose; temporal and semantic entailment remains a model/author judgment.

Derive stable server-owned event IDs, recordedChapter, occurrence/learning dates, source paths, conflict markers and supersedes links from validated rows in deterministic chapter/source order. Supersession follows recording chapters and exact identities, never inferred aliases or another actor. Same-chapter conflicts retain all alternatives; a later state links to the prior chapter group. Re-reading before chapter N excludes all records from N or later even if their claimed occurrence was earlier. Keep a bounded recent history with explicit omitted counts; source files retain full history. Persist current chapter transitions in normalized settlement, rebuild history from rows rather than trusting model-authored ledger metadata, and expose a text-only expandable ledger with saved stage results. Keep only latest states in the existing writing prompt to avoid narrating obsolete history. No graph database or extra LLM stage.

The standalone benchmark currently omits stream:true while production uses it. Reuse the existing stream adapter with a fixed 600-second request cap and 4096 output tokens; preserve cases, prompts, model, temperature, two requests and no retries/failover. Store the requested policy and allowlisted response timings/completion on success and failure. The parser must reject unfinished/truncated output. A successful live pair proves this transport path can finish, not that upstream timeouts can never recur or writing quality improved.

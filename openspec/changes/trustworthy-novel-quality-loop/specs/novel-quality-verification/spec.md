## ADDED Requirements

### Requirement: Local review fallback preserves length defects
When model review remains invalid after its existing correction allowance, local review SHALL report both underlength and overlength drafts as repairable length issues using the existing bounds. It SHALL pass these findings to revision without extra model calls or bypassing publication checks.

#### Scenario: Invalid review follows an overlong draft
- **WHEN** a target of 800 characters produces an 1186-character draft and both model review responses are invalid
- **THEN** local review includes a major length issue identifying the 960-character maximum and revision receives a compression instruction that preserves required story transitions

### Requirement: Bounded automatic continuation
Automatic pipeline draft and revision continuation SHALL measure the assembled candidate before merging it. A candidate above the existing chapter maximum SHALL be preserved separately with a warning while the previous prose and remaining length defect stay visible. Continuation prompts SHALL preserve the current chapter ending and SHALL NOT unconditionally request a new scene to fill a length deficit.

#### Scenario: Short prose receives an excessive addition
- **WHEN** an automatic continuation would increase the chapter above its maximum length
- **THEN** the engine keeps the prior prose, records the rejected addition, ends that continuation loop, and leaves the existing review and revision gates enabled

#### Scenario: Continuation remains within the target bounds
- **WHEN** a continuation adds prose without exceeding the maximum
- **THEN** the existing bounded continuation behavior remains available

### Requirement: Empty hard-conflict markers
The engine SHALL ignore only whole explicit empty values `无` and `none`, optionally with sentence-ending punctuation, in hard-conflict markers or arrays. It SHALL retain substantive conflicts including descriptions beginning with `无法`.

#### Scenario: A model explicitly reports no conflict
- **WHEN** a valid planning response ends with `BLOCKING_CONFLICT: 无`
- **THEN** the marker alone does not block the pipeline

### Requirement: Independent prose-only reader review
Production revision assessment and manual re-verification SHALL include a separate reader request containing only fixed criteria and current prose. It SHALL exclude outline, prior draft, project memory/style and previous scores/issues. Findings SHALL cite actual prose and receive stable server-owned B identifiers in the existing issue ledger.

#### Scenario: Reader finds a problem after semantic verification passes
- **WHEN** a valid reader result reports a major reading defect
- **THEN** publication readiness fails and the existing bounded targeted repair addresses that finding

#### Scenario: Reader request fails or returns invalid evidence
- **WHEN** the reader request fails or remains invalid after one format retry
- **THEN** prose remains intact, readiness is needs_work and retryable, and reader failure alone does not trigger prose rewriting

#### Scenario: A previous reader finding is no longer mentioned
- **WHEN** a subsequent blind reading does not repeat an earlier B issue
- **THEN** that issue remains in the semantic resolution ledger and cannot disappear without a validated resolution

### Requirement: Relevant historical memory evidence
The engine SHALL retrieve relevant earlier settlement passages from the current project using the chapter outline and brief. Evidence SHALL include chapter, relative file path and line range, remain subordinate to approved current canon and preserve contradictory sources rather than silently merging facts. Retrieval SHALL add no model calls or source-file changes.

#### Scenario: Relevant memory is older than the latest five files
- **WHEN** an earlier settlement matches the current chapter query
- **THEN** it can enter writing, continuation, review and revision prompts regardless of recency

#### Scenario: Memory has unknown or later chapter provenance
- **WHEN** a memory has unknown chapter or belongs to the current or a future chapter
- **THEN** it is excluded from historical evidence

#### Scenario: Project ownership or containment fails
- **WHEN** a memory path escapes the project or the expected project identity differs
- **THEN** retrieval rejects access before foreign evidence enters a prompt

#### Scenario: Memory is missing or budget limits are reached
- **WHEN** no usable memory exists or file/context budgets are reached
- **THEN** writing remains available with empty or bounded evidence and explicit limit notices without invented memory

#### Scenario: Semantic verification is retried
- **WHEN** the stored chapter is re-verified
- **THEN** historical evidence is retrieved under the same ownership and temporal rules without rewriting prose

### Requirement: Anchored scene fragment repair
The optional second revision SHALL use server-owned evidence windows when all unresolved issues are uniquely localizable in the current revision and no global quality problem requires a whole-chapter rewrite. Replacements SHALL preserve all text outside those windows and remain within the existing model-call budget.

#### Scenario: A localized character issue remains
- **WHEN** current-text evidence uniquely identifies a fragment and other chapter regions need no repair
- **THEN** the model returns fragment replacements, the server preserves the surrounding prose, and the assembled chapter is verified again

#### Scenario: Replacement response is malformed
- **WHEN** an edit contains missing, duplicate or unknown fragment identifiers, empty text or stale source anchors
- **THEN** the system preserves the entire prior revision and assessment and reports the failed repair

#### Scenario: Issue occurs next to a heading or scene separator
- **WHEN** an evidence window would include a chapter heading or explicit scene separator
- **THEN** the window stops at that boundary and leaves the heading or separator unchanged

#### Scenario: Evidence is ambiguous or the defect is global
- **WHEN** issue evidence cannot be uniquely located or the chapter has a length, rhythm or global score defect
- **THEN** the system retains its bounded full-chapter repair path without pretending to know semantic scene boundaries

### Requirement: Server-owned review issue ledger
The system SHALL normalize every valid review issue into a server-owned ledger entry with a stable identifier, severity, category, original evidence, and requested fix. The identifier SHALL remain unchanged through revision, verification, persistence, and rendering.

#### Scenario: Review issues receive stable identifiers
- **WHEN** a review returns three valid issues without identifiers
- **THEN** the server stores them as `R001`, `R002`, and `R003` in review order

#### Scenario: Model-provided identifiers are not trusted
- **WHEN** a review returns missing, duplicate, or arbitrary issue identifiers
- **THEN** the server replaces them with its own stable identifiers

### Requirement: Evidence-backed semantic revision verification
After a revision is produced, the system SHALL run an independent semantic verification against the chapter outline, draft, review ledger, project style contract, and revised prose. The verifier SHALL classify each ledger issue as `resolved`, `partially_resolved`, or `unresolved`, and SHALL provide revised-text evidence plus any remaining problem. A valid primary quote SHALL be a continuous source span with the original punctuation and internal whitespace. The server MAY match equivalent LF and CRLF line endings and SHALL retain the literal source span.

#### Scenario: Resolved issue cites revised prose
- **WHEN** the verifier marks `R001` as resolved and its evidence can be located in the revised prose
- **THEN** the server accepts the resolution state for publication assessment

#### Scenario: Resolution evidence is absent from the revision
- **WHEN** the verifier marks an issue as resolved but its evidence is empty or cannot be located in the revised prose
- **THEN** the server treats that issue as unresolved

#### Scenario: Verifier detects a new major defect
- **WHEN** the verifier finds a material continuity, causality, character, pacing, style, rhythm, originality-risk, or retention problem not present in the review ledger
- **THEN** the server adds a server-owned `V` issue to the assessment ledger

#### Scenario: A later verifier omits an earlier new issue
- **WHEN** targeted revision or semantic retry follows a verification that discovered a `V` issue
- **THEN** the server carries that identifier into the next verifier ledger and rejects responses that omit its resolution state
- **AND** further new issues receive unused `V` identifiers

### Requirement: Bounded targeted revision loop
The system SHALL produce at most two complete revision passes for one pipeline revision stage. The second pass SHALL target unresolved semantic issues and current deterministic findings instead of broadly rewriting effective prose.

#### Scenario: First revision resolves all major issues
- **WHEN** the first semantic verification has no unresolved major issues and all deterministic publication gates pass
- **THEN** the system does not request a second revision pass

#### Scenario: First revision leaves major issues
- **WHEN** the first semantic verification leaves one or more major issues unresolved
- **THEN** the system performs one targeted second revision and verifies it once more

#### Scenario: Second revision still has defects
- **WHEN** the second verification still reports unresolved major issues
- **THEN** the system stops automatic rewriting and completes the stage with `needs_work`

### Requirement: Server-owned publication readiness
The server SHALL compute publication readiness from validated evidence rather than accepting a model-authored pass statement. A chapter SHALL be `publish_ready` only when semantic verification is valid, unresolved major issues equal zero, unresolved minor issues do not exceed three, critical deterministic findings equal zero, visible length is between 90% and 120% of target, editorial quality is at least 75, and retention potential is at least 70.

#### Scenario: High score cannot hide a major issue
- **WHEN** editorial quality and retention potential exceed their thresholds but one major issue remains unresolved
- **THEN** publication status is `needs_work`

#### Scenario: All publication gates pass
- **WHEN** every publication-readiness condition passes
- **THEN** publication status is `publish_ready`

#### Scenario: Legacy result has no assessment
- **WHEN** a stored pipeline predates the publication assessment fields
- **THEN** the system exposes status `unassessed` and does not infer readiness from the legacy score

### Requirement: Save prose regardless of readiness
The system SHALL allow a completed revision to be saved for `publish_ready`, `needs_work`, and `unassessed` outcomes. It SHALL persist the status and unresolved issues without presenting `needs_work` as a failed file save.

#### Scenario: Needs-work chapter is saved
- **WHEN** a completed revision has unresolved major issues
- **THEN** the chapter prose and quality metadata are saved and the UI clearly labels it `needs_work`

### Requirement: Fail closed on unavailable semantic verification
An empty, invalid, exhausted, or unavailable verifier SHALL never produce `publish_ready`. The system SHALL preserve the prose, record a retryable verification reason, and assign `needs_work`.

#### Scenario: Verifier returns invalid JSON twice
- **WHEN** the initial verifier response and one format-correction response are both invalid
- **THEN** the system saves the revision as `needs_work` with reason `verification_invalid`

#### Scenario: Verifier request fails
- **WHEN** the model request fails before a valid verification is returned
- **THEN** the system saves the revision as `needs_work` with reason `verification_unavailable`

### Requirement: Verifier scores use strict numeric bounds
The verifier parser SHALL accept editorial-quality and retention-potential scores only when each raw value is a finite number from 0 through 100 inclusive. It SHALL reject out-of-range values rather than clamping them into the accepted range.

#### Scenario: Verifier returns an inflated score
- **WHEN** the verifier returns `999` for editorial quality or retention potential
- **THEN** the response is invalid, the normal format-correction retry is used, and the malformed score cannot produce `publish_ready`

#### Scenario: Verifier returns boundary scores
- **WHEN** the verifier returns numeric scores of `0` or `100`
- **THEN** those values remain valid inputs to the server-owned publication policy

### Requirement: Carried major issues require a changed revision baseline
The server SHALL retain a normalized prose fingerprint for unresolved V/B findings. A major carried finding SHALL NOT resolve when its baseline is missing or identical to the current normalized prose. Failed verification SHALL preserve existing baselines.

#### Scenario: Reader changes its verdict without a prose edit
- **WHEN** the semantic verifier resolves a carried major finding but the prose differs only in punctuation or whitespace from its recorded baseline
- **THEN** the issue remains unresolved and publication readiness is needs_work

#### Scenario: Legacy finding lacks a baseline
- **WHEN** a carried major finding has no recorded revision fingerprint
- **THEN** resolution is refused and the current baseline is recorded for subsequent repairs

### Requirement: New semantic findings cite existing prose
The server SHALL reject new verifier issues whose evidence cannot be located in the revised prose using the same primary quote rules as resolution evidence.

#### Scenario: Verifier invents a quotation
- **WHEN** new-issue evidence is absent from the revision
- **THEN** the response enters the bounded correction retry and cannot produce a valid assessment if the evidence remains invalid

### Requirement: Chapter-boundary character and knowledge state
Settlement SHALL accept optional bounded character and knowledge records with evidence located in the final revision. Writing and semantic verification SHALL receive the latest earlier state per character and attribute or fact, with source chapter and path. Missing knowledge SHALL remain unspecified.

#### Scenario: Character learns a secret later
- **WHEN** a record says a character learns a fact in chapter 18 and chapter 15 is being written
- **THEN** that record is excluded; earlier records govern chapter 15

#### Scenario: Latest state conflicts within a chapter
- **WHEN** two records for the same character and attribute conflict in the latest applicable chapter
- **THEN** both remain visible with a conflict warning rather than being silently merged

#### Scenario: Settlement invents evidence
- **WHEN** a structured state cites evidence absent from the final revision
- **THEN** settlement validation rejects it through the existing correction path

#### Scenario: Earlier state is lexically unrelated
- **WHEN** a valid earlier state does not match the chapter outline terms
- **THEN** it remains available in the bounded state context independent of passage ranking

### Requirement: State budgets preserve priority and usable records
Bounded state selection SHALL prioritize knowledge constraints over descriptive state groups. It SHALL retain whole conflict groups and continue considering later groups when one exceeds the remaining budget, with an omission notice.

#### Scenario: Many descriptive states compete with a knowledge constraint
- **WHEN** ordinary character states exceed the context budget and a knowledge constraint is available
- **THEN** the knowledge constraint is considered before descriptive states

#### Scenario: One conflict group exceeds the entire budget
- **WHEN** a conflict group cannot fit but a later independent group can
- **THEN** the later group is retained and the omission is reported without selecting only one side of the conflict

### Requirement: Unresolved critical facts stop progression
After bounded revision the system SHALL block settlement and automatic progression when any major continuity, character or causality finding is not resolved. It SHALL preserve prose, assessment and optional draft saving. Noncritical findings SHALL retain existing progression behavior, subject to other existing gates.

#### Scenario: Final revision retains a serious knowledge conflict
- **WHEN** a major character or continuity issue remains unresolved or partially resolved
- **THEN** the revision and pipeline become blocked, retain readable issue identifiers, and the automatic runner does not execute settlement

#### Scenario: Author repairs the critical problem
- **WHEN** the blocked revision is retried and critical findings are resolved
- **THEN** the pipeline can proceed to settlement

#### Scenario: Only stylistic concerns remain
- **WHEN** the assessment contains style or pacing findings without other blocking conditions
- **THEN** its needs_work label is retained without adding a critical-fact progression block

### Requirement: Retry and re-verification maintain quality gates
Revision retries SHALL retain same-provenance prior V/B issues and revision text. Manual re-verification before settlement SHALL synchronize progression with the revised quality assessment, while preserving unrelated conflicts, explicit stop requests, and already settled history.

#### Scenario: Retry returns unchanged prose and omits earlier findings
- **WHEN** a retry verifier omits carried V/B findings
- **THEN** verification fails closed and the findings remain in the assessment

#### Scenario: Re-verification discovers a new critical issue
- **WHEN** a pipeline awaiting settlement receives a critical quality finding
- **THEN** it is blocked at revision before settlement

#### Scenario: Quality block clears but another conflict remains
- **WHEN** re-verification resolves quality findings but the pipeline has an unrelated revision conflict
- **THEN** the unrelated conflict continues to block progression
### Requirement: New scene plans receive evidence-backed acceptance
New outline generation SHALL return a bounded structured plan with server-owned scene IDs and goal, motivation, conflict, choice and outcome. Semantic verification SHALL cover every scene exactly once with a valid state and exact prose evidence for fulfilled/partial results. Fulfilled results SHALL describe an actual change. Quiet relationship or knowledge changes SHALL be valid outcomes. Historical free-text outlines SHALL remain compatible and SHALL NOT imply scene coverage was checked.

#### Scenario: A high-scoring chapter omits a scene
- **WHEN** review scores are high but a planned scene is missing or partially fulfilled
- **THEN** the chapter receives bounded repair and cannot advance to settlement while the scene remains incomplete

#### Scenario: The verifier fabricates a scene quotation
- **WHEN** a scene result quotes text absent from the revision
- **THEN** verification uses the existing correction budget and fails closed if evidence remains invalid

#### Scenario: A scene changes trust without action spectacle
- **WHEN** a quiet scene fulfills its planned choice and relationship change with actual prose evidence
- **THEN** scene acceptance does not require a fight, reversal or climax

### Requirement: Sample comparisons are reproducible and anonymously reviewable
The benchmark SHALL use fixed original cases, versioned prompts, the same selected model and generation settings, and bounded calls without failover or automatic revision. It SHALL record prompt/case hashes and measured call counts/latency. Unavailable token usage or cost SHALL remain unknown. Human comparison HTML SHALL omit condition assignments and SHALL export ratings separately from the assignment record. Live generation SHALL require an explicit CLI option; a small sample comparison SHALL NOT be represented as proof of quality improvement.

#### Scenario: Offline validation runs without credentials
- **WHEN** the benchmark runs in dry-run or with an injected test model
- **THEN** it makes no network calls and permits deterministic output and anonymity checks

#### Scenario: Live generation fails on the selected model
- **WHEN** a selected model request fails
- **THEN** the benchmark records the failure without silently substituting another model or fabricating an output
### Requirement: Sample failures retain safe diagnostics
Benchmark records SHALL retain an allowlisted failure category and validated numeric HTTP status when available. They SHALL exclude raw provider messages, endpoints and credentials, and report each call's success or safe failure without introducing retries or modifying versioned prompts.

#### Scenario: A gateway returns a long error containing private request details
- **WHEN** a benchmark request fails with an HTTP error and a provider message
- **THEN** only the HTTP category and numeric status are persisted, while the original message is omitted

#### Scenario: A previous record has no failure details
- **WHEN** an old benchmark record contains only failed status
- **THEN** the system does not invent a retrospective failure reason

### Requirement: API checks reflect usable generation responses
A connection test SHALL reject responses lacking usable final text, including reasoning-only responses. HTTP 524 SHALL report an upstream response timeout without displaying the raw error page. Model transport diagnostics SHALL retain bounded call counts and exclude credentials and raw provider errors.

#### Scenario: Endpoint returns only internal reasoning
- **WHEN** an HTTP 200 connection-test response contains reasoning but no final text
- **THEN** the connection test fails with an actionable final-text error, without exposing the reasoning

#### Scenario: Gateway rejects a slow response
- **WHEN** an API call returns HTTP 524
- **THEN** its error identifies an upstream response timeout and offers retry or model/service changes without claiming that local timeout increases will fix it

### Requirement: Long novel transport preserves response completeness
Long novel pipeline and re-verification requests SHALL consume supported SSE responses within the existing timeout and token limits. The adapter SHALL preserve ordinary JSON compatibility without an automatic transport retry. SSE text SHALL be returned only after normal completion and a terminal DONE event; incomplete, malformed, errored, reasoning-only or token-truncated responses SHALL fail. A timeout or completed terminal event SHALL release the reader. Existing novel quality gates SHALL still apply to complete text.

#### Scenario: Gateway streams a slow chapter
- **WHEN** a provider sends UTF-8 text deltas in fragmented SSE events and terminates normally
- **THEN** the adapter returns the concatenated final text without internal reasoning or other choices

#### Scenario: Stream breaks after several paragraphs
- **WHEN** the stream ends or times out before its completion marker
- **THEN** the call fails without returning the partial text as a completed chapter

#### Scenario: Provider ignores the stream request
- **WHEN** the provider returns an ordinary JSON completion
- **THEN** the adapter reads the valid final text from that response without a second request

### Requirement: Editorial comparisons retain located related evidence
Semantic and reader issues MAY include relatedEvidence. When supplied, the system SHALL validate up to three distinct exact quotes of at most 500 characters each against the reviewed prose, preserve them in issue ledgers, and include every anchor in localized repair planning. Invalid or ambiguous repair anchors SHALL use whole-text repair. Single-quote legacy issues SHALL remain compatible.

#### Scenario: A repeated action appears far from its earlier occurrence
- **WHEN** a valid issue cites both the later repeated action and the earlier action
- **THEN** the repair context contains both locations rather than only the later paragraph

#### Scenario: A comparison quote is invented
- **WHEN** the model supplies a related quotation absent from the reviewed prose
- **THEN** the review uses the existing bounded correction and fails closed if it remains invalid

#### Scenario: Repeated words serve a narrative function
- **WHEN** an object, name or phrase repeats with new information or an intentional voice function
- **THEN** review instructions do not treat frequency alone as a defect or require automatic synonym replacement

#### Scenario: A character avoids answering
- **WHEN** short dialogue or a change in willingness to speak is supported by the scene or supplied project voice constraints
- **THEN** repair preserves that function rather than forcing all characters into uniformly long or ornate speech

### Requirement: Verification scores use an explicit scale
Semantic verification instructions SHALL specify the existing 0–100 scale for editorial quality and retention potential. Stored and returned scores SHALL remain literal values; the system SHALL NOT infer an alternative scale or multiply low scores to pass existing quality thresholds.

#### Scenario: A verifier returns eight
- **WHEN** a semantic verifier returns 8 for an editorial score
- **THEN** the assessment records 8, not 80, and applies the existing quality threshold

### Requirement: Sequential validation uses actual settled memories
The diagnostic check SHALL default to a no-call dry-run. Live checks SHALL use a new isolated project, existing seven-stage execution and reader verification, with bounded requests and elapsed time. A later chapter SHALL use memory persisted by its successful predecessor. Failed or blocked stages, failed settlement persistence and exhausted budgets SHALL stop the experiment without advancing. Records SHALL retain stage results, request hashes, retrieved memory and safe failure categories without credentials or raw provider errors.

#### Scenario: First chapter cannot complete revision
- **WHEN** the existing revision gate blocks the first chapter
- **THEN** its draft and assessment are retained, later chapters are not started, and cross-chapter success is not claimed

#### Scenario: Settled knowledge changes in the previous chapter
- **WHEN** a chapter successfully persists supported character knowledge records
- **THEN** subsequent chapter prompts retrieve those records with their source chapter, while independent reader review remains prose-only
### Requirement: Targeted repair cannot silently worsen chapter length
The final targeted repair SHALL NOT replace assessed prose when it introduces or increases an underlength or overlength defect. The system SHALL retain the prior prose with its matching assessment, preserve the rejected candidate and reason, and report the rejection without extra generation or verification calls. Localized prompts SHALL provide an aggregate replacement budget accounting for immutable text and separators. Suggested fixes SHALL remain subordinate to canon and established narrative constraints.

#### Scenario: Repair removes a contradiction but makes a valid chapter too short
- **WHEN** targeted repair returns fewer than the minimum characters from a previously in-range revision
- **THEN** the prior revision and its unresolved issue ledger remain active, the rejected candidate is retained separately, and no assessment is copied onto the wrong prose

#### Scenario: Already overlong prose moves toward the target
- **WHEN** the candidate is shorter than an overlong revision and does not cross below the minimum
- **THEN** normal semantic verification may continue, with remaining length defects still reported
### Requirement: Local repairs preserve unedited source text
Localized repair prompts SHALL request exact anchored edits within validated evidence windows. The system SHALL reject ambiguous, missing, overlapping or mixed-schema edits atomically and preserve unedited text. Legacy full-window responses SHALL remain compatible. No additional prose generation pass SHALL be introduced.

#### Scenario: Two edits target overlapping source spans
- **WHEN** a local response contains overlapping anchors in the same source window
- **THEN** no part of that response is applied and prior prose remains recoverable

### Requirement: Transport timing can be diagnosed without response disclosure
An optional diagnostic callback SHALL report bounded metadata about response headers, first stream byte, first final-text delta and completion timing, including failures. It SHALL NOT contain URLs, secrets, response text or reasoning text; callback failures SHALL NOT change generation results.

#### Scenario: Server responds but does not complete its stream
- **WHEN** the request reaches its existing timeout after receiving bytes
- **THEN** diagnostics distinguish that state from receiving no headers, and partial text still cannot be returned as completed prose

### Requirement: Stopped sequential checks can resume without regenerating completed work
Explicit diagnostic resume SHALL validate the original case, model settings, saved pipeline provenance and completed artifacts before making calls. It SHALL preserve an immutable prior report/pipeline snapshot and append attempt evidence under fresh bounded budgets. It SHALL reuse successful stages, retry only the failed stage, and preserve all existing progression gates. Active, blocked, completed or inconsistent records SHALL be rejected without mutation or model calls.

#### Scenario: Budget expires during second-chapter settlement
- **WHEN** the caller explicitly resumes that stopped run
- **THEN** the first new call is second-chapter settlement, prior prose and assessments are unchanged, and the third chapter starts only after real settlement succeeds

#### Scenario: Saved memory or pipeline input no longer matches
- **WHEN** a checkpoint has a missing or edited completed artifact or inconsistent provenance
- **THEN** resume refuses before archiving, altering state or calling the model

### Requirement: Prose instructions discourage state inventories and padding
Versioned writing, review and repair guidance SHALL distinguish needed state changes from redundant recaps, preserve functional short dialogue and check new grammatical or action-sequence defects. In-range prose SHALL NOT be padded solely to match the nominal target. New sequential fixtures SHALL specify consistent character pronouns, while resumed historical fixtures retain their original input.

#### Scenario: Removing repetition leaves an in-range chapter
- **WHEN** redundant state statements are removed while length remains allowed
- **THEN** repair guidance does not ask for replacement filler and independent review still checks syntax and newly introduced defects

### Requirement: Independent verification does not wait unnecessarily
Semantic and prose-only reader verification SHALL run concurrently for the same revision when reader review is enabled. The assessment SHALL await both branches and retain existing failure, evidence, format-correction and request-budget rules. Neither review SHALL consume the other review output as context.

#### Scenario: Semantic review is slow while reader review is ready
- **WHEN** semantic verification is pending
- **THEN** the reader request starts independently, but no assessment or next stage is accepted before both complete

#### Scenario: One concurrent reviewer fails
- **WHEN** either reviewer fails or exhausts its existing correction allowance
- **THEN** readiness fails closed and valid findings from the other branch are retained without extra retries

### Requirement: File-write claim detection distinguishes direct prohibitions
Non-prose output validation SHALL accept a direct prohibition on claiming a file write without treating it as an executed write. A later positive write claim SHALL still be rejected.

#### Scenario: Planning output repeats an execution boundary
- **WHEN** a planning result says it must not claim to have created files
- **THEN** that prohibition alone does not cause a format-correction call, while an additional assertion that files were written remains invalid

### Requirement: Settlement preserves identity and uncertainty
Settlement SHALL receive bounded prior structured state context for identity alignment, while all new evidence remains grounded in current final prose. An optional previousKey SHALL refer to a loaded earlier record of the same character and type, and SHALL be normalized to its historical fact/aspect name before storage. Invalid references and duplicate normalized identities SHALL fail validation within the existing correction allowance.

#### Scenario: A known fact is described with a new name
- **WHEN** the new record explicitly references the earlier fact name for the same character
- **THEN** the saved record uses that stable name so the later state replaces the earlier state in retrieval

#### Scenario: A quotation supports only conjecture
- **WHEN** a new known record quotes explicit conjectural language
- **THEN** validation requires direct evidence or uncertain status; old files remain unchanged and legacy conjectural known records are conservatively presented as uncertain with a notice

#### Scenario: A chapter ends before an action
- **WHEN** a cabinet remains closed or a letter remains unread
- **THEN** settlement instructions preserve the current state and require a later transition, rather than forbidding the action permanently

### Requirement: Silence is not evidence of ignorance
New unknown records SHALL require a direct ignorance expression in their current-prose evidence. Behavioral silence or lack of a question SHALL not alone justify unknown. Unsupported records SHALL use the existing single correction, requesting a direct quote or omission without fabricated knowledge. Legacy unsupported unknown rows SHALL be excluded from effective structured context with bounded notices, without changing old files or removing supported sibling rows.

#### Scenario: Character does not ask a question
- **WHEN** the quote only describes not asking, silence or looking away
- **THEN** unknown fails validation and omission does not imply known or uncertain

#### Scenario: Historical unsupported unknown follows a supported known record
- **WHEN** a later unsupported unknown record is encountered during retrieval
- **THEN** it does not override the earlier supported record and the excluded evidence is identified in bounded notices

#### Scenario: An excluded unknown supplied an established fact name
- **WHEN** settlement loads historical identities whose knowledge evidence was rejected
- **THEN** it may reuse bounded names-only hints for the same character and fact without adopting the rejected status, and any new knowledge still requires current-prose evidence

### Requirement: Malformed historical states are isolated
Historical state reading SHALL preserve valid sibling records when individual rows fail structural validation. Invalid or oversized arrays SHALL be skipped without discarding a valid other state collection. Invalid chapter provenance SHALL still reject the entire entry. Structural and evidence notices SHALL share bounded detail output. New settlement validation SHALL remain strict and historical files SHALL remain unchanged.

#### Scenario: One old knowledge row has a missing field
- **WHEN** an otherwise valid historical entry contains a malformed knowledge row
- **THEN** valid knowledge and character-state siblings remain usable, and the malformed row supplies neither a state nor an identity hint

#### Scenario: Many old entries have structural errors
- **WHEN** repeated malformed entries or rows are loaded
- **THEN** only five bounded detailed notices plus an omitted-count summary are emitted for these errors

### Requirement: Internal chapter mismatches cannot bypass memory validation
Parseable JSON memory with an explicit internal chapter inconsistent with its source filename SHALL be excluded from structured states, ranked passages and compatible memory highlights. Invalid chapter types SHALL not be coerced into matching chapters. Accepted source text and line references SHALL remain unchanged. Legacy text without an explicit JSON chapter SHALL remain available through raw retrieval.

#### Scenario: Future settlement has an earlier filename
- **WHEN** a file named for chapter 1 explicitly declares chapter 8 inside its JSON
- **THEN** none of its facts or summary enters chapter 3 memory passages, states or compatible highlights

#### Scenario: Legacy text has no JSON chapter
- **WHEN** a historical plain-text memory has an eligible filename chapter
- **THEN** it remains available with its original source lines

### Requirement: Source-traceable chapter context checklist
Writing, review and revision SHALL receive a deterministic checklist of already-loaded task, planning, memory and style inputs without additional model calls or inferred story facts. It SHALL preserve the distinction between planned events and historical knowledge, expose source reasons and hashes, bound its prompt preview, and persist with the initial stage request.

#### Scenario: Historical facts and planned outcomes coexist
- **WHEN** a chapter has prior knowledge states and a current outline
- **THEN** the checklist labels the outline as a plan and historical states as sourced constraints, without treating proposed outcomes as already known

### Requirement: Repeatable continuity benchmark
The existing benchmark SHALL support a separate fixed-history continuity corpus and explicit paired variants with identical inputs and model parameters. Dry runs SHALL require no credentials or network, and blind review SHALL expose case-specific criteria without exposing variant identities. Existing benchmark defaults SHALL remain unchanged.

#### Scenario: One continuity case is selected
- **WHEN** a user selects a valid continuity case
- **THEN** the plan contains exactly two requests, one per variant, with the same case hash and no implicit retries

### Requirement: Traceable state changes
The system SHALL keep world states separate from actor-specific knowledge, preserve source evidence and recording chapters, distinguish occurrence from learning dates, and expose deterministic supersession links without modifying historical files. Legacy missing dates SHALL remain unspecified. Same-chapter conflicting states SHALL remain visible and future source chapters SHALL remain excluded even when they claim an earlier event date. History limits SHALL be explicit.

#### Scenario: Key changes hands before another character learns it
- **WHEN** a world-state record dates a transfer to chapter 2 and a character learns it in chapter 3
- **THEN** the two events retain distinct dates and namespaces, and chapter 3 generation cannot see the chapter 3 settlement in advance

#### Scenario: Conflicting sources precede a resolved state
- **WHEN** two different states exist for the same identity in one chapter and a later chapter provides a new state
- **THEN** both historical alternatives remain in the ledger and the later event links to both without silently choosing a winner

### Requirement: Recoverable serial chapter persistence
Enabled chapter auto-save SHALL validate its destination before model generation and again during persistence. Generated results SHALL be durably retained with current provenance before file persistence. Persistence retry SHALL reuse a valid retained result without another model call, preserve creative input fingerprints and pass through all existing quality and ownership checks.

#### Scenario: Chapter destination belongs to another project
- **WHEN** an auto-saving pipeline points at a different novel project
- **THEN** it fails before a model call and neither project's chapter content is modified

#### Scenario: Destination changes during generation
- **WHEN** the model completes but final destination validation rejects the save
- **THEN** the stage fails with its output and assessments retained, and no settlement or next chapter runs

#### Scenario: Author corrects a failed save destination
- **WHEN** an idle failed task receives a valid new destination and has a provenance-valid pending result
- **THEN** retry persists that same result without generation or changing earlier stage inputs, and a quality-blocked result remains blocked

#### Scenario: Retained result provenance is invalid
- **WHEN** retry encounters a pending result with mismatched provenance
- **THEN** it rejects reuse and does not write the chapter or silently regenerate it

#### Scenario: Reverification is requested before a pending save finishes
- **WHEN** a revision still has pending persistence
- **THEN** both review execution and application reject it without model calls or advancement to settlement

#### Scenario: Reverification follows a corrected save destination
- **WHEN** a saved revision has an operational save-root override and no destination in its legacy save record
- **THEN** assessment metadata is updated at the corrected destination rather than the original input destination

### Requirement: Complete streamed benchmark responses
Live paired benchmarks SHALL use the existing bounded streaming transport, record its requested limits and safe completion timings, and reject incomplete responses. Both variants SHALL retain identical transport settings with no automatic retry or provider failover.

#### Scenario: Stream closes before normal completion
- **WHEN** a benchmark receives partial text but no valid completion
- **THEN** the request is recorded as failed and the partial text is not scored as a complete chapter

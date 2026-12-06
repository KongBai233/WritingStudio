## 14. Relevant historical memory retrieval

## 15. Independent blind reader review

- [x] 15.1 Add failing tests for prompt isolation, evidence validation, stable reader issues and fail-closed readiness.
- [x] 15.2 Integrate bounded reader calls, targeted repair and manual re-verification; require production server wiring.
- [x] 15.3 Present reader results, verify persistence/escaping and call limits, run full Node tests/spec checks and reload the idle service.

Verification (2026-09-09, batch 3): reader unit tests initially failed for missing isolation, validation and gating; UI regression failed before the reader card, and an unresolved-major downgrade regression failed before conservative merging. Final Node suite: 620 tests, 619 passed, 1 skipped, 0 failed. Tests cover isolated prose-only calls, exact quotations, bounded retry, B issue continuity and reopening, two-pass revision, failure-only no-rewrite behavior, manual re-verification, saved metadata and escaped UI summaries. Syntax, CRLF-aware diff checks and strict OpenSpec validation pass. No active pipeline was found; service restarted to PID 29384, health returned ok and served app.js contains the reader UI. No existing prose was rewritten or paid generation performed. Each assessed revision now adds one reader call, with at most one format retry; model judgments remain imperfect and require real-chapter evaluation.

- [x] 14.1 Reproduce old-memory omission and test relevance, source locations, deterministic limits, temporal exclusion and project isolation.
- [x] 14.2 Implement bounded project-local retrieval and propagate evidence through stage prompts, continuation, repair and re-verification.
- [x] 14.3 Verify integration without additional model calls, document usage, run full Node tests and strict specification validation, and reload the idle service.

Verification (2026-09-09, batch 2): new retrieval and integration tests failed before implementation. Focused suite: 61 passed. Complete Node suite: 608 tests, 607 passed, 1 skipped, 0 failed. Coverage includes old relevant facts beyond five recent files, deep passages, line provenance, duplicate/conflicting evidence, excerpt limits, oversized-file notices, current/future/unknown chapter exclusion, foreign ownership and junction escape, continuation, targeted prompts and manual re-verification. Syntax, CRLF-aware diff checks and strict OpenSpec validation pass. No active pipeline was found; service restarted to PID 10596 and health returned `ok: true`. Existing novel and memory files were not rewritten; no paid model calls were made. Retrieval is lexical over saved settlement files, not a semantic search guarantee or a new canonical fact database.

## 1. Characterization and failing quality contracts

- [x] 1.1 Add focused failing tests for server-owned review issue identifiers, verifier schema validation, evidence lookup, new verifier issues, and fail-closed status.
- [x] 1.2 Add failing publication-policy tests proving that unresolved major issues, excessive length, low editorial quality, and low retention potential independently produce `needs_work` while saving remains allowed.
- [x] 1.3 Add failing rhythm fixtures for connected prose, fragmented micro-sentence prose, rapid dialogue, system messages, verse, localized climax fragments, and the three rhythm profiles.
- [x] 1.4 Add a regression fixture modeled on the observed failure: a review identifies major semantic defects, an unchanged revision removes only surface patterns, and publication readiness must remain blocked.

## 2. Quality verification and rhythm policy

- [x] 2.1 Create `novel-quality-verification.mjs` with pure issue normalization, verifier prompt, strict response validation, revised-evidence matching, targeted repair prompt, and publication assessment functions.
- [x] 2.2 Extend `novel-prose-quality.mjs` with line classification, visible sentence and paragraph metrics, rhythm profile normalization, threshold evaluation, and explainable rhythm findings.
- [x] 2.3 Add deterministic format-health calculation and expose length upper-bound failure at 120% of target without changing generic article scoring.
- [x] 2.4 Verify the focused quality and rhythm unit tests pass before pipeline integration.

## 3. Revision pipeline integration

- [x] 3.1 Normalize structured review output into the stable issue ledger while preserving existing review JSON compatibility.
- [x] 3.2 Replace repeated revision-stage surface repair with the bounded two-pass flow: initial revision, inspection, semantic verification, optional targeted second revision, final inspection, and final verification.
- [x] 3.3 Persist `publicationAssessment` on the revision stage and propagate rhythm profile, attempt counts, reason codes, unresolved issues, and three quality results through pipeline job recovery.
- [x] 3.4 Ensure settlement consumes the final saved revision text but cannot modify or self-certify its publication assessment.
- [x] 3.5 Run focused pipeline execution, state, recovery, provenance, and project-isolation tests.

## 4. Saving and semantic re-verification

- [x] 4.1 Extend chapter-save metadata additively with the versioned quality assessment while keeping legacy chapter readers compatible.
- [x] 4.2 Ensure `publish_ready`, `needs_work`, and `unassessed` prose all save successfully and that save responses keep readiness separate from file-write success.
- [x] 4.3 Add a project-scoped re-verification route that reassesses the stored final revision without rewriting prose and rejects cross-project or stale-provenance access.
- [x] 4.4 Add API tests for valid retry, invalid verifier output, unavailable verifier, legacy assessment, and project isolation.

## 5. Author-facing controls and evidence

- [x] 5.1 Add the connected, balanced, and punchy rhythm selector to serial controls, default to connected, and carry the value through new pipeline input and resumed state.
- [x] 5.2 Render the server-owned publication badge separately from save status and replace the authoritative novel total with format health, editorial quality, and retention potential results.
- [x] 5.3 Render explainable rhythm metrics and an ordered issue ledger with original evidence, revised evidence, remaining problem, severity, and resolution state.
- [x] 5.4 Show re-verification only for retryable verification failures and update assessment rendering without changing the stored prose.
- [x] 5.5 Add DOM contract and execution-state tests for new controls, legacy `unassessed` rendering, needs-work saves, issue ordering, and retry behavior.

## 6. End-to-end verification

- [x] 6.1 Run all focused Node tests for the quality loop and fix only regressions caused by this change.
- [x] 6.2 Run the complete Node and Python test suites required by the repository and record exact pass, fail, and skip counts.
- [x] 6.3 Launch the local service and perform a real-browser smoke test for rhythm selection, publication badges, score separation, issue evidence, needs-work saving, and re-verification.
- [x] 6.4 Review the final diff against the OpenSpec requirements, confirm no unrelated dirty-worktree files were changed, and update every completed task checkbox with evidence.

## 7. Post-audit hardening

- [x] 7.1 Add failing tests proving verifier scores outside 0-100 are invalid while exact boundary values remain valid.
- [x] 7.2 Implement strict raw verifier score validation and verify the focused quality-policy tests pass.
- [x] 7.3 Add a failing single-newline micro-sentence fixture, require explicit verse structure for exclusion, and preserve dialogue/system/marked-verse behavior.
- [x] 7.4 Add real temporary-file permission tests and restrict existing and newly written model configuration to the current user and SYSTEM.
- [x] 7.5 Remove the confirmed one-off `_patch-pipeline-routes.mjs` artifact while preserving unrelated untracked files and the two deletion decisions that still belong to the author.
- [x] 7.6 Give every custom-select trigger a field-and-value accessible name and verify the runtime accessibility tree plus keyboard behavior.
- [x] 7.7 Add anti-framing, referrer, and MIME security headers without breaking current scripts, inline style state, or Google Fonts.
- [x] 7.8 Run focused tests, full Node and Python suites, dependency audit, production dashboard build, strict OpenSpec validation, and desktop/mobile browser smoke tests including the narrow creation action bar.

## 8. Review regression fixes

- [x] 8.1 Reject malformed new verifier issues and exercise format correction plus exhausted-retry behavior without losing prose.
- [x] 8.2 Preserve fractional scores and apply publication thresholds before any display rounding.
- [x] 8.3 End the short-verse exception when ordinary narration or a structural boundary resumes; cover verse-to-prose transitions.
- [x] 8.4 Restrict the retryable flag to invalid or unavailable verification, not valid quality failures or publish-ready results.
- [x] 8.5 Update the vulnerable nanoid development dependency without unrelated upgrades; run regression tests, dashboard build, audits, and strict specification validation.

## 9. Follow-up audit fixes

- [x] 9.1 Preserve verifier-discovered issues across targeted revision and semantic retries, validate every carried issue, and allocate non-colliding V identifiers.
- [x] 9.2 Reject quality metadata updates when saved prose differs from the exact reviewed text; preserve existing prose and metadata on rejection.
- [x] 9.3 Run regression and complete Node tests, Python tests, dashboard build, and strict specification validation.

## 10. Chapter overwrite audit fix

- [x] 10.1 Add a failing overwrite regression covering multiple metadata records for the same prose, backup preservation, and unrelated chapter isolation.
- [x] 10.2 Reset old assessment and score and refresh previews when overwriting chapter prose.
- [x] 10.3 Verify the complete Node suite and strict specification validation, including the accompanying Windows startup failure and readiness regression tests.

## 11. Manual save and re-verification linkage

- [x] 11.1 Reproduce stale manually saved quality metadata with the real server route and orchestration, isolated disk storage, and a stubbed semantic verifier.
- [x] 11.2 Persist manual save references and their save roots, retaining earlier copies and supporting existing automatic-save references.
- [x] 11.3 Re-verify all linked saved copies without rewriting prose and verify project-local and external destinations after disk reload.
- [x] 11.4 Run complete Node tests and strict specification validation.

## 13. Sample calibration and localized scene repair

- [x] 13.1 Add failing tests for sample calibration propagation, anchored scene repairs, unchanged surrounding prose, and rejected malformed edits.
- [x] 13.2 Add shared sample-calibration guidance with a clearly labeled generic example and project-anchor precedence without an extra model call.
- [x] 13.3 Localize evidence-backed issues to scene fragments, apply validated replacements, and verify the assembled chapter within the existing second-pass budget.
- [x] 13.4 Run focused and complete Node tests, strict specification checks, and reload the idle local service.

Verification (2026-09-09, sample calibration and scene fragments): failing tests demonstrated missing calibration, unrestricted complete-text repair and headings consumed by evidence windows. The final Node suite reports 600 tests, 599 passed, 1 skipped, 0 failed. Coverage includes CRLF preservation, overlapping/disjoint windows, missing/duplicate/unknown IDs, stale anchors, global-defect fallback, title/separator protection, full-chapter re-verification and unchanged previous text on invalid edits. Syntax, CRLF-aware diff checks and strict OpenSpec validation pass. No active pipeline was found; the launcher restarted the local service and `/api/health` returned `ok: true`. No paid model calls or existing novel rewrites were performed; literary improvement still needs evaluation on real generated chapters.

## 12. Connected narration enforcement

- [x] 12.1 Reproduce 19–29 character sentence leakage, repeated short-pair exemptions, and fragmented final prose incorrectly progressing.
- [x] 12.2 Share explicit rhythm instructions across generation, continuation, verification, and targeted repair; remove conflicting fragment encouragement.
- [x] 12.3 Tighten connected measurement and limit short-pair exemptions while preserving dialogue and explicit verse.
- [x] 12.4 Preserve and optionally save unfinished prose but block settlement and next-chapter progression on rhythm failure; show a pending-repair message.
- [x] 12.5 Run complete Node tests, syntax/spec checks, and verify the local service loads the updated code.

Verification (2026-09-09, rhythm enforcement): three regression scenarios failed before implementation and pass afterward. Focused quality and execution suite: 64 passed. Complete Node suite: 592 tests, 591 passed, 1 skipped, 0 failed. Server/frontend syntax and strict OpenSpec validation pass. With no running pipeline found, the local launcher restarted the service; health returned HTTP 200 and served app.js contains the pending-rhythm-repair message. Existing prose and historic assessments were not rewritten, and no paid model generation was performed.

Verification (2026-09-08, manual save): the new route/orchestration regression failed with stale `needs_work` disk metadata before the fix and passes afterward. It covers project-local and external copies, disk reload, and unchanged prose. Full Node suite: 589 tests, 588 passed, 1 skipped, 0 failed; strict OpenSpec validation and diff whitespace checks pass. No paid model calls or live service restart. Historical manual saves without a pipeline reference are not inferred or migrated; saving them again establishes the association.

Verification (2026-09-08, second audit): overwrite and early-exit startup regressions failed before implementation and now pass. Full Node suite: 588 tests, 587 passed, 1 skipped, 0 failed. Strict OpenSpec validation passes. An isolated delayed-listener fixture verifies successful startup, status, and shutdown in one PowerShell session; a failing child verifies nonzero failure, diagnostic output, and absence of a stale PID file. No live studio process was restarted. Python and dashboard build were not rerun because this patch changes only the Node chapter overwrite path and Windows launcher.

Verification (2026-09-08): the second-pass ledger, semantic retry ledger, changed-prose metadata, and Windows stop regression checks failed before their respective fixes and pass afterward. Complete Node suite: 585 tests, 584 passed, 1 skipped, 0 failed. Python 3.10 from `webnovel-writer/scripts`: 778 passed. Dashboard build and strict OpenSpec validation pass; the existing ECharts size warning remains. Windows process termination is tested with mocked OS calls; no real user process was terminated. The launcher now starts an absolute script path and leaves legacy relative-path processes untouched when their project identity cannot be verified. No paid model calls, live service restart, or historical quality migration was performed.

Verification (2026-09-05): ten new regression tests failed before their fixes and pass afterward. The complete Node suite reports 581 tests, 580 passed, 0 failed, and 1 skipped. Only nanoid changed dependency version (3.3.17 to 3.3.18); root and dashboard audits report zero vulnerabilities. Dashboard production build and strict OpenSpec validation pass; the existing ECharts chunk-size warning remains. Local HTTP smoke checks return 200 for the updated entry and exact-score-display script. No paid generation, historical assessment migration, or existing-prose rewrite was performed; Python was not rerun because this regression patch does not change Python code.
## 16. Evidence and unchanged-revision audit fixes

- [x] 16.1 Reproduce unchanged carried major findings and invented new-issue evidence with failing tests.
- [x] 16.2 Persist server-owned normalized revision fingerprints for V/B findings; fail closed on unchanged or missing baselines and validate new evidence against prose.
- [x] 16.3 Verify repair, persistence, legacy and unavailable-verifier cases, run full tests and reload the service.

Verification (2026-09-16): the three initial regression tests failed before the fixes. Five new regression tests now cover unchanged/punctuation-only reader findings, persistence, real repairs, legacy baselines, semantic failure baseline preservation, and invented-evidence retries. Full Node suite: 627 tests, 626 passed, 1 skipped, 0 failed. Syntax, strict OpenSpec validation and CRLF-aware diff checks pass. No running pipeline found; restarted local service (PID 32616), homepage HTTP 200 and health ok. No paid model requests or historical prose rewrites performed.

## 17. Chapter-boundary character and knowledge state

- [x] 17.1 Test source-evidence validation, temporal filtering, latest state and conflict preservation.
- [x] 17.2 Extract optional structured states during settlement and carry chapter-boundary state into writing and semantic review using existing memory budgets.
- [x] 17.3 Document the behavior, run regression checks and reload the idle service.

Verification (2026-09-16, character state): two initial regression cases failed before implementation. Added temporal/actor/conflict/budget tests and extended the real pipeline prompt integration fixture for continuation, repair and manual verification. Full Node suite: 630 tests, 629 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and focused diff checks pass. No running pipeline found; restarted service PID 30264, homepage HTTP 200 and health ok. No additional model calls, historical migration or novel rewrites. Chapter-boundary state and evidence validation are deterministic; interpretation of evidence and narrative adherence still depend on model quality. Usage and limits: docs/character-knowledge-state.md.

## 18. State context budget fixes

- [x] 18.1 Reproduce knowledge starvation and oversized-conflict early termination.
- [x] 18.2 Prioritize knowledge constraints, keep whole conflict groups, skip oversized groups and account for serialized size.
- [x] 18.3 Run full regressions, update usage notes and reload the idle service.

Verification (2026-09-17): two new regression tests reproduced knowledge starvation and oversized-conflict early termination before the fix. Full Node suite: 632 tests, 631 passed, 1 skipped, zero failures. Syntax and strict OpenSpec validation pass. No running pipelines found; service restarted PID 30516, homepage HTTP 200 and health ok. No model requests or existing novel changes. Scene-level acceptance remains outside this state-budget repair.

## 19. Critical factual quality progression gate

- [x] 19.1 Reproduce unresolved factual findings advancing to settlement and verify noncritical cases remain allowed.
- [x] 19.2 Block revision completion for unresolved major continuity, character and causality findings without preventing draft saves.
- [x] 19.3 Verify automatic runner stop, persistence/reload, repair retry, full regressions and local service health.

Verification (2026-09-19): two new tests reproduced critical findings advancing into settlement before the fix. Regression coverage includes major continuity/character/causality, partial resolution, noncritical/minor/resolved cases, automatic runner stop, auto-save, store reload and repair retry. Updated the prior two-pass progression test to the authorized policy. Full Node suite: 635 tests, 634 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and diff checks pass. No running pipeline found; restarted PID 14692, homepage HTTP 200 and health ok. No paid model calls or existing novel rewrites; model classification accuracy was not evaluated with real chapters.

## 20. Retry ledger and re-verification progression consistency

- [x] 20.1 Reproduce retry issue loss and manual re-verification failing to update progression.
- [x] 20.2 Carry prior valid V/B findings and revision text into retry; share quality-gate calculation between completion and re-verification.
- [x] 20.3 Verify new blocks, quality-only release, unrelated conflicts, stopped/completed histories, persistence and full regression suite.

Verification (2026-09-19, retry/reverify): reproduced missing V/B retry context and stale progression in three failing tests before implementation. Added persisted rhythm/stop regression. Focused execution/gate tests and full Node suite pass: 639 tests, 638 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and diff checks pass. Restarted idle service PID 26396; homepage HTTP 200 and health ok. No paid generation, historic settlement deletion or existing prose rewrites.

## 21. Reproducible samples and scene acceptance

- [x] 21.1 Add fixed original Chinese cases, versioned baseline/candidate prompts, bounded opt-in live generation and anonymous human comparison with separate assignment records.
- [x] 21.2 Validate new structured scene outlines and evidence-backed per-scene results within existing semantic review and repair budgets; preserve legacy outline compatibility.
- [x] 21.3 Gate progression on incomplete scene coverage, show scene evidence, and test retry/reverification and failure paths.
- [x] 21.4 Run offline regressions and a bounded live sample comparison, record measurement limits, validate the specification and reload the idle service.

Verification (2026-09-20, scene acceptance and sample benchmark): seven initial integration cases failed before implementation; further regressions reproduced truncated-plan bypass, retry-context omission and Chinese chapter mismatch. Added 28 tests across scene schema, integration, UI and benchmark. Full Node suite: 667 tests, 666 passed, 1 skipped, zero failures. Existing end-to-end fixtures now emit valid structured outlines and scene evidence without weakening their assertions. Syntax, strict OpenSpec and focused whitespace checks pass. Idle service restarted PID 24860; homepage HTTP 200 and health ok. Browser automation could not connect, so visual browser verification was not performed; UI escaping/render/export were checked offline.

The explicit live benchmark used the selected grok-4.6 configuration, four calls, zero revision/retry/failover calls. Two fantasy requests failed; both urban requests returned prose. The successful outputs contained 476 and 634 Han characters (requested 600–1000); both failed the existing connected-rhythm check, with about 90% short narrative sentences. Only one complete comparison pair is available, and no human ratings have been collected. This is a prompt-intervention smoke experiment, not an end-to-end pipeline result or evidence of improved writing quality. Token usage/cost were unavailable, not zero. Artifacts: ./local-validation/novel-benchmark-20260919-scenes. Existing project prose was not modified.

## 22. Correct rhythm evidence and diagnose sample failures

- [x] 22.1 Reproduce mixed-dialogue overcounting and narration hidden between quotes; count narrative spans while preserving conservative handling of unmatched quotes and ordinary quoted terms.
- [x] 22.2 Provide bounded original short-sentence evidence with correct line numbers and explicit length bounds to existing targeted revision, without relaxing gates or adding automatic calls.
- [x] 22.3 Record allowlisted benchmark failure categories and safe progress without raw provider diagnostics or hidden retries; keep v1 prompts unchanged.
- [x] 22.4 Re-measure saved samples, test the production repair prompt on a bounded live sample, run regressions and document remaining quality limits.

Verification (2026-09-21): initial regressions reproduced mixed-line overcounting (32 sentences instead of 8), narration omitted between utterances (0 instead of 8), absent located evidence, absent repair bounds and lost failure diagnostics. A further regression preserves brief actions beside speech verbs. Added 10 tests; the full suite reports 677 tests, 676 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and whitespace checks pass. Restarted the idle service PID 37264; homepage HTTP 200 and health ok.

Re-measurement of unchanged September 19 samples with measurementVersion 2 yields short-narrative ratios 90.91% and 87.5%; both remain outside connected thresholds. These are corrected measurements, not improved prose. A two-call, no-retry, fixed-model production targeted-prompt smoke check was executed against the saved samples; both requests returned HTTP 524, so literary/repair improvement remains unverified. Existing novel projects and previous artifacts were not overwritten. The benchmark now records safe failure categories, but earlier failures without diagnostics cannot be retrospectively classified. Smoke artifacts and repeatable one-off script: ./local-validation/novel-repair-check-20260921.

## 23. API transport diagnosis and response integrity

- [x] 23.1 Compare fixed short JSON/SSE requests on the selected API without retries or failover, and start a bounded production-repair transport comparison.
- [x] 23.2 Reproduce and fix connection-test false success for empty/reasoning-only responses; provide actionable 524 diagnostics.
- [x] 23.3 Use long-request evidence to decide transport changes, preserving complete-output validation, time limits and existing request budgets.
- [x] 23.4 Run regression checks and bounded live validation, document actual quality results and reload the idle service.

Verification (2026-09-22): initial regressions reproduced connection-test false success and unhelpful 524 diagnostics. Four more regressions reproduced missing SSE parsing, waiting past DONE, incomplete-stream handling and uncancelled body readers; additional tests caught JSON fallback accepting token-truncated text and missing streaming integration at both novel routes. Added 11 tests. Final full Node suite: 688 tests, 687 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and focused whitespace checks pass. Restarted the idle service PID 17276; homepage HTTP 200 and health ok. No browser visual checks were needed for this server-only behavior change.

Six bounded live diagnostic/validation calls used the selected grok-4.6 without automatic retries or provider failover. Short JSON and SSE requests succeeded. The long production-targeted-repair prompt returned HTTP 524 at 125.8 seconds in JSON; the initial SSE diagnostic reached its 180-second cap. A separate SSE probe with the existing 600-second website budget completed normally in 362 seconds with 789 characters. The new production adapter separately passed a live short SSE call. The successful repair sample changed short-narrative ratio from 90.91% to 6.67% under measurementVersion 2, and length from 589 to 789 characters. Deterministic checks pass, but repeated wording/actions remain on manual reading; semantic/reader verification and the complete seven-stage pipeline were not run live. No claim of publish readiness or general literary improvement is made. No existing novel or configuration files were changed. Artifacts: ./local-validation/novel-api-check-20260922; behavior and protocol sources: docs/novel-api-transport.md.

## 24. Paired editorial evidence and character expression

- [x] 24.1 Reproduce loss of related quotations, missing repair windows and absent UI evidence; keep existing single-quote records compatible.
- [x] 24.2 Validate bounded relatedEvidence in semantic and reader review, preserve it through issue ledgers and repair windows, and display escaped quotations.
- [x] 24.3 Strengthen existing review and repair instructions for redundant descriptions, repeated actions and project-grounded character voice without adding calls or lexical bans.
- [x] 24.4 Compare the saved sample with a bounded reader/repair check, run regressions and restart the idle service; report remaining literary limitations.

Verification (2026-09-22, paired editorial evidence): initial regressions reproduced dropped related quotes, absent distant repair windows, invalid initial-review evidence, missing UI evidence and unspecified scoring scale. Added 10 tests. Final Node suite: 698 tests, 697 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and focused whitespace checks pass. Restarted the idle service PID 25452; homepage HTTP 200, health ok and browser reload confirmed. Associated-evidence rendering and escaping were verified offline; local HTML browser preview was blocked by browser URL policy, with no bypass attempted.

Eight bounded grok-4.6 calls compared old/new prose-only review, performed two repairs and separately verified each repair through semantic and reader checks. No automatic retries or provider failover. New review supplied paired quotes but omitted one issue caught by the baseline; valid earlier findings remained in the ledger. First repair resolved three old findings but reader review found an unbridged doorway-to-table movement. First semantic scores were 8/8 and remain unchanged; the next prompt explicitly specifies 0–100, without rescaling or weakening gates. The second repair added only the missing transition (apart from blank-line changes), preserving every original dialogue. Final sample: 795 characters, 20% short narrative sentences, no micro narrative sentences; length and connected-rhythm checks pass. Final semantic scores: 84/81, all four prior findings resolved; two minor style findings remain (lunch-box state repetition and late coat introduction). The existing assessment returns publish_ready because these are within its minor-issue allowance; this is an automatic threshold result, not a claim of literary excellence. No full seven-stage live pipeline, cross-chapter benchmark or human panel was run. No existing novel or model configuration was changed. All raw results, comparison and limits: ./local-validation/novel-editing-check-20260922; documentation: docs/novel-editorial-evidence.md.

## 25. Honest status labels and sequential chapter validation

- [x] 25.1 Show automatic-check status and unresolved suggestion counts without changing persisted statuses, scores or gates; verify legacy and unresolved issue cases.
- [x] 25.2 Add an isolated sequential check using real seven-stage execution, settlement and memory retrieval; test memory handoff and stop-on-failure/budget behavior.
- [x] 25.3 Execute a bounded three-chapter live check with the selected model; retain all stage/call evidence and report blockers without bypassing gates.
- [x] 25.4 Run regressions, inspect results, document limitations and reload the idle service.
- [x] 25.5 Fix the live-discovered bare chapter-label rhythm false positive with a new measurement version; retain original live measurements and real length defects.

Verification (2026-09-22): added 11 tests for truthful automatic labels, actual settlement-to-next-chapter retrieval with injected model output, blocked/failure/budget stops, dry-run and standalone heading measurement. Initial tests reproduced missing labels/counts, missing diagnostic execution and the bare 第1章 false positive; a deadline test also reproduced budget exhaustion being mislabeled as ordinary failure. Full Node suite: 709 tests, 708 passed, 1 skipped, zero failures. Syntax, strict OpenSpec and focused whitespace checks pass. Restarted idle website PID 6332 after the final code change; homepage HTTP 200, health ok and browser reload confirmed. Quality-card labels/counts were exercised offline; no imported historical project was available in the browser to visually exercise that card.

The three-chapter live plan stopped in chapter 1 revision after 13 grok-4.6 requests and 46.16 minutes: zero chapters completed settlement, and chapters 2–3 were not started. All transport calls returned; two semantic responses required existing format correction because cross-paragraph evidence removed newlines. Initial prose had 814 characters and an ownership contradiction; the first repair resolved that but introduced a contradictory expectation of oral cabinet-number disclosure. Independent reader review found it; the second bounded repair resolved all eight recorded issues, and final semantic/reader/scene checks were valid (editorial 86, retention 84, reader no new issues). However it shrank to 679 characters against minimum 720. The running process still used measurementVersion 2, which falsely counted 第1章 and blocked progression at 28.57% short narration. Version 3 fixes that false positive; separate remeasurement of byte-identical final prose yields 23.08%, while the assessment remains needs_work solely for length_below_minimum. Original pipeline and saved assessment were not rewritten or advanced. No provider failover, extra stage retry, manual prose patch, third repair or existing-novel modification. This is not a successful real cross-chapter validation. Full evidence, separate corrected assessment and readable prose: ./local-validation/novel-sequential-check-20260922. Documentation: docs/novel-sequential-check.md.
## 26. Bounded repair length regression protection (2026-09-23)

- [x] 26.1 Reproduce targeted repair shrinking a valid chapter and preserve both candidates without stale assessment reuse.
- [x] 26.2 Supply exact aggregate editable-length budgets and canon-first repair guidance; keep stable prompt prefixes.
- [x] 26.3 Clarify contiguous scene quotations without relaxing literal evidence validation.
- [x] 26.4 Run focused and full regression checks, validate specs and restart the idle service.

Batch 26 evidence: failing integration tests showed short/long candidates were accepted and consumed extra verification calls; they now retain the assessed prose, unresolved evidence and durable rejected candidate. Overlong text improving toward target still proceeds to verification. Unicode/CRLF aggregate budgets and contiguous-quote guidance pass. Offline replay of five recorded real responses from batch 25 retains 767 characters, rejects the 679-character candidate and preserves V001/B001–B004 unresolved; zero network/model calls, no historic writes. This proves the guard, not prompt effectiveness or cross-chapter writing quality. Full suite: 713 tests, 712 passed, 1 skipped, zero failures; syntax and strict OpenSpec valid. Idle service restarted as PID 19948; homepage 200 and health ok. Replay and evidence: ./local-validation/novel-repair-guard-check-20260923/.
## 27. Real prompt and sequential validation (2026-09-23)

- [x] 27.1 Execute the current production pipeline on the fixed three-chapter case with the selected model and existing bounded-stop policy; retain failures.
- [x] 27.2 Test the new targeted prompt once against the same historical repair input and inspect its actual candidate, separately from recorded setup responses.
- [x] 27.3 Document observed results and unverified coverage without changing production prompts or thresholds during evaluation.

Batch 27 result is NOT a quality pass. Sequential live run: grok-4.6, 6 requests, 24.28 minutes, chapter 1 revision timed out at 600.012 seconds; zero completed chapters, no settlement or chapter 2/3, no live scene-verification-v2 call. Initial prose: 813 characters, 7.14% short narration. Review located one major pacing issue and three minor issues. Separate same-input targeted-v4 generation: one new request (187.413 seconds), four recorded setup responses, candidate 704 characters (minimum 720), 26.67% short narration (limit 25%). Guard rejected it and retained the 767-character input/assessment; candidate had no new semantic/reader verification. Old candidate had 679 characters and 23.08% short narration under the same measurement version. One uncontrolled historical comparison cannot establish prompt improvement. Seven new model requests total, no failover or historic writes; the two experiments overlapped, so latency is not a controlled comparison. Evidence: ./local-validation/novel-sequential-live-20260923/verification-notes.md. No production code changes or new full-suite claim in this evaluation batch.
## 28. Precise local repair and transport diagnosis (2026-09-23)

- [x] 28.1 Reproduce precise-edit validation and safe transport timing gaps with failing tests.
- [x] 28.2 Request minimal anchored edits within existing scene windows; preserve legacy replacements and reject overlapping/ambiguous edits atomically.
- [x] 28.3 Add opt-in numeric transport telemetry without changing timeouts, completion checks, provider or retries.
- [x] 28.4 Run regressions and a bounded live repair/transport check, document limits and reload the idle service.

Batch 28 verification (2026-09-24): seven added tests cover precise edits, atomic rejection, legacy/precise pipeline integration and safe stream/JSON/timeout telemetry; the existing sequential failure test now checks allowlisted persisted telemetry. Full suite 720 tests, 719 passed, 1 skipped, zero failures. Syntax, whitespace checks and strict OpenSpec validation passed. Website restarted as PID 32228; homepage 200 and health ok.

The September 23 live attempt was found with a vanished process and only a started request record: outcome unknown, original report preserved. A new bounded September 24 experiment reconstructed the same pre-repair state with four recorded setup responses and made three real grok-4.6 calls: one v5 precise repair, one semantic verification, one prose-only reader review, no format retries/failover. Five anchored edits produced 790 characters, 23.08% short narration, zero micro-sentences; length and rhythm pass. All eight prior issues resolved, all three scenes fulfilled, semantic scores 86/84. Two new minor reader suggestions remain (repeated hesitation and an overloaded long sentence); publish_ready means automatic threshold pass with two suggestions, not human editorial endorsement. Total 1005673 ms (16.76 minutes). Repair headers at 2161 ms, first bytes 2163 ms, first final text 577149 ms, complete at 586003 ms; most delay preceded final text, not connection establishment. This locates the observed wait but does not fix or explain provider internals. No three-chapter success claim; full-stage initial revision and upstream latency remain unproven. Evidence: ./local-validation/novel-precise-repair-check-20260924/verification-notes.md.

## 29. Fresh sequential validation with transport evidence (2026-09-24)

- [x] 29.1 Run the unchanged production pipeline on a new isolated three-chapter case under the fixed model, 48-call and 60-minute caps.
- [x] 29.2 Inspect real settlement, next-chapter retrieval, prose continuity and independent review; retain failures and input limitations.
- [x] 29.3 Document actual coverage, latency and remaining editorial defects without converting partial results into a three-chapter pass.

Batch 29: grok-4.6, 18 calls, 3600031 ms, budget_exhausted. Chapter 1 completed all seven stages and real settlement. Chapter 2 completed revision and both reviews but its settlement request exhausted the remaining 68596 ms (timeout after 68606 ms); chapter 3 never started. Both assessed chapters meet existing automatic gates: 746/799 characters, short narration 0%/20%, editorial 81/77, retention 83/82, two fulfilled scenes each, with 2/3 unresolved minor records (two chapter-2 records overlap). No format correction, extra revision, v5 targeted call or failover occurred. Chapter-1 ownership and unknown-number memory was truly retrieved in chapter 2; its prose reveals 17 only after the register is shown and preserves Zhou's key ownership. Chapter-2 settlement and chapter-3 transitions remain unverified. The fixture leaves gender unspecified initially but uses female pronouns in later briefs, while chapter 1 chose male pronouns; this input limitation prevents attributing the observed change solely to forgetting. Repeated state exposition, filler and awkward syntax remain despite automatic passes. Seven source hashes unchanged, no production edits or fresh full-suite claim. Homepage 200 and health ok. Full evidence: ./local-validation/novel-sequential-precise-20260924/verification-notes.md.

## 30. Resume evidence and reduce state exposition (2026-09-24)

- [x] 30.1 Reproduce missing resume behavior and verify preservation, provenance rejection and per-attempt budgets.
- [x] 30.2 Resume stopped diagnostic runs at the failed stage with archived evidence and no completed-stage regeneration; fix new-case gender canon.
- [x] 30.3 Strengthen versioned writing/review/repair rules for state exposition, padding and syntax without extra calls or stricter rhythm thresholds.
- [x] 30.4 Run focused/full regressions, inspect the real checkpoint without network, document limits and reload the idle service.

Batch 30 verification: five new tests plus expanded existing coverage first reproduced missing resume, prompt guidance and acceptance of prepended memory edits. Final full suite: 725 tests, 724 passed, 1 skipped, zero failures. Syntax and strict OpenSpec checks passed. Resume tests preserve prior prose, assessments and settled memory, archive original evidence, enforce fresh per-attempt budgets and reject mismatched inputs/artifacts, blocked/active records and concurrent calls. The actual batch-29 checkpoint passed read-only preflight at chapter-2 settlement with its report hash unchanged; no historical resume call or invented settlement was made. One real same-model/temperature reader-v3 call on unchanged 799-character chapter 2 completed in 189129 ms with valid evidence and three minor suggestions, including closing suspense explanation omitted by the older blind review. It still missed the awkward subject transition and did not retain every older finding; new generation/repair effectiveness and full three-chapter completion remain unverified. Upstream latency remains unresolved. Website restarted idle as PID 32560, homepage 200 and health ok. Evidence: ./local-validation/novel-resume-improvement-20260924/verification-notes.md.

## 31. Concurrent independent verification and resumed live coverage (2026-09-25)

- [x] 31.1 Reproduce serialized independent reviews and cover failure/correction/budget behavior.
- [x] 31.2 Overlap semantic and prose-only reader calls without changing gates or call budgets; prioritize syntax checks in versioned reader instructions.
- [x] 31.3 Run regressions, reload the idle website and resume the real checkpoint with preserved prior evidence.
- [x] 31.4 Inspect actual third-chapter continuity, persisted knowledge transitions and timing; report any remaining limits.
- [x] 31.5 Reproduce the live planning-output false positive for a prohibition on claiming file writes; accept the prohibition while retaining detection of subsequent positive claims.

Batch 31 live verification: resumed the unchanged historical checkpoint, archived its original report and pipelines, and completed all three chapters including real settlement. The new attempt made 11 calls in 2134363 ms (35.57 minutes); prior 18 calls and both prior revisions/assessments remained identical. Chapter 3 has 726 characters, 0% short narration, scores 86/84, six old findings marked resolved and three scenes fulfilled; reader v4 returned no issues. Semantic and reader calls started 7 ms apart and overlapped 132191 ms, with both awaited before settlement. This verifies overlapping requests, not a controlled end-to-end speed improvement. Draft/revision still took 547/584 seconds. Manual review retains awkward/filler phrasing, insufficient proof that the father waited specifically for her, unstable fact names leaving old unknown alongside newer known records, and settlement upgrading speculation to known. The old fixture's pronoun inconsistency remains; this is a mixed-version resume, not a fresh three-chapter prompt comparison. A post-run regression fix removes the false positive that caused planning correction call 21; the original call 20 now passes local replay with no new model call. Live evidence and the later source change are recorded separately in ./local-validation/novel-concurrent-check-20260925/verification-notes.md.

Final post-fix checks: 731 tests, 730 passed, 1 skipped, zero failures; syntax and strict OpenSpec validation passed. Idle website reloaded as PID 32540, homepage 200 and health ok. The post-run false-positive fix was replayed against actual call 20 locally; it is not retroactively included in the frozen live source hashes.

## 32. Evidence certainty and stable settlement identities (2026-09-27)

- [x] 32.1 Reproduce unsupported known claims, missing settlement identity context and renamed-state updates.
- [x] 32.2 Pass prior state identities to settlement, canonicalize explicit same-actor references, and preserve uncertainty without rewriting historical files.
- [x] 32.3 Verify bounded correction, actual historical-output replay and regressions; reload the idle website and document limits.

Batch 32: four initial failing state tests plus integration/correction and bounded-notice coverage. Final full suite: 737 tests, 736 passed, 1 skipped, zero failures; syntax and strict specification checks passed. Two real same-model settlement calls (185243/153102 ms) completed without format correction, retaining historical prose and replaying prior artifacts explicitly into an isolated project. Cabinet-number unknown was replaced by known under the same names; both key states use chapter 3; father-waiting claims remain uncertain, and later actions are permitted with transitions. The diagnostic harness initially used an invalid pipeline ID; its failure is retained and the paid response was replayed locally after fixing the ID, without another model request. Historical report/files unchanged. Local replay rejects both old speculative known claims, and legacy reading projects them conservatively without rewriting files. Post-run notice-budget fix separately tested. Remaining limits: inference from silence to unknown, semantic identity matching, unchanged old aliases/prose; no complete new writing run or semantic-entailment guarantee. Idle website reloaded, PID 27640, homepage 200 and health ok. Evidence: ./local-validation/novel-memory-check-20260927/verification-notes.md.


## 33. Silence does not establish ignorance (2026-09-27)

- [x] 33.1 Reproduce unsupported unknown records from silence, behavior and the real chapter-2 settlement.
- [x] 33.2 Require direct ignorance evidence, exclude unsupported historical unknown records with bounded notices, and guide omission rather than invented knowledge.
- [x] 33.3 Verify correction limits, historical replay, a bounded real settlement and regression tests; reload the idle service and record limits.

Batch 33: full suite 743 tests, 742 passed, 1 skipped, zero failures. Syntax and strict specification checks passed. One real chapter-2 settlement call used the unchanged grok-4.6 model and 0.7 temperature, took 218198 ms and required no correction. It omitted the unsupported father-departure unknown while retaining cabinet and collection facts. The live run exposed renewed cabinet-name drift after invalid old unknown rows were excluded. A subsequent fix retains bounded names-only hints (16 / 2000 characters), with no knowledge status, for settlement matching and previousKey validation. This later fix passed regression tests and a controlled local replay with explicit supplied references; it was not verified by another live model call. Historical source report unchanged; no new three-chapter writing run. Idle service reloaded as PID 9732. Evidence: ./local-validation/novel-unknown-check-20260927/verification-notes.md.

## 34. Isolate malformed historical state records (2026-10-19)

- [x] 34.1 Reproduce valid sibling loss and unbounded malformed-history notices.
- [x] 34.2 Skip malformed historical rows or arrays locally, preserve chapter provenance and strict new-output validation, and bound notices.
- [x] 34.3 Run focused/full regressions, check the idle website and document actual coverage.

Batch 34: four new tests reproduced valid sibling loss and unbounded structural notices before the fix. Focused 81 tests passed; full suite 747 tests, 746 passed, 1 skipped, zero failures. Syntax and strict OpenSpec validation passed. No new model calls or three-chapter writing run. Historical reading now isolates malformed rows/arrays while retaining strict chapter provenance and new-output validation. Idle service reloaded as PID 17672; homepage HTTP 200 and health ok. See docs/character-knowledge-state.md for coverage and limits.

## 35. Keep mismatched chapters out of all memory context (2026-10-19)

- [x] 35.1 Reproduce internal chapter mismatches leaking through raw retrieval and compatible highlights.
- [x] 35.2 Share chapter-envelope validation across structured states, retrieval and highlights while preserving legacy text and source lines.
- [x] 35.3 Verify regressions and idle service health; document coverage and limitations.

Batch 35: two new integration tests reproduced metadata-mismatched chapters entering ranked passages and compatible highlights. Added coverage for invalid chapter types, legacy text/JSON compatibility and filling five highlight slots from valid older memories. Full suite 750 tests, 749 passed, 1 skipped, zero failures. Syntax and strict OpenSpec checks passed. Idle website reloaded as PID 22908, homepage HTTP 200 and health ok. No model calls or new three-chapter writing run; this validates explicit JSON metadata boundaries, not semantic provenance of prose or malformed JSON.

## 36. Chapter context checklist and writing regression corpus (2026-10-19)

- [x] 36.1 Add failing tests for deterministic bounded source checklists, stage persistence and isolated A/B regression cases.
- [x] 36.2 Compile a source-traceable checklist from already loaded draft/review/revision inputs, retain evidence boundaries and expose it with saved results.
- [x] 36.3 Extend the existing benchmark with a continuity suite, case selection, an explicit checklist comparison and case-specific human review criteria; preserve existing defaults.
- [x] 36.4 Run offline checks and a bounded real comparison, record actual outcomes without claiming automatic literary improvement, and reload the idle site.

Batch 36: focused 96 tests passed; full suite 757 tests, 756 passed, 1 skipped, zero failures. Syntax checks passed. Continuity dry run plans six calls for three independent cases, or two for one selected case. The real silence-knowledge-v1 comparison used grok-4.6, temperature 0.7, maxTokens 4096, two calls and zero retries/revisions. Both variants failed with upstream HTTP 524 (129414 ms / 127972 ms); no prose or valid preference result exists. This is not evidence of writing improvement or a new three-chapter run. Idle service reloaded as PID 10300; homepage HTTP 200, health ok, browser homepage and serial workspace loaded. No saved pipeline was loaded in the browser; populated checklist rendering was verified by automated tests. Evidence: ./local-validation/novel-context-check-20261019/verification-notes.md.

## 37. Traceable state transitions and benchmark transport (2026-10-19)

- [x] 37.1 Reproduce missing benchmark streaming/completion telemetry, use the existing bounded stream adapter and run one unchanged real paired case.
- [x] 37.2 Add failing tests for world/knowledge separation, chapter provenance, stable transition identities, supersession and conflict preservation.
- [x] 37.3 Implement additive settlement records and a bounded derived transition ledger, persist current transitions and expose their history with stage results without rewriting legacy files.
- [x] 37.4 Verify integration, full regressions, service/UI behavior and actual live results; record remaining limits.

Batch 37: full suite 766 tests, 765 passed, 1 skipped, zero failures. Red/green tests covered streamed benchmark requests and incomplete responses, independent world/knowledge dates, conflict-preserving supersession, multiple prior evidence rows, persisted/reloaded IDs and normalized source paths, stage snapshots and text-only UI. Syntax and strict OpenSpec validation passed. Idle site restarted as PID 31432; homepage 200, health ok and browser serial workspace loaded. Populated ledger rendering was exercised by automated tests, not an invented browser pipeline. The same silence-knowledge-v1 prompts (hashes unchanged), grok-4.6, temperature 0.7 and 4096 token limit completed in two streamed calls with a 600-second per-call cap, no retries/failover. Completed in 251326 ms / 197175 ms; first text 226547 ms / 190103 ms. Baseline 577 Han characters was underlength, checklist candidate 622 was in range; repetition and unprovided naming remain editorial concerns. This verifies the transport path, not new ledger prompting or three consecutive chapters. Evidence and limits: docs/novel-benchmark-stream-verification-20261019.md and ./local-validation/novel-context-stream-check-20261019/verification-notes.md.

## 39. Recover serial chapter save failures (2026-10-23)

- [x] 39.1 Reproduce cross-project save rejection before/after generation and preserve the existing ownership guard.
- [x] 39.2 Preflight saves, durably retain generated stage results, and retry persistence with validated provenance and unchanged quality gates.
- [x] 39.3 Allow an operational save-root correction without changing creative fingerprints, and clear terminal polling busy state without adopting stale task responses.
- [x] 39.4 Run full regressions, back up and correct the affected idle task's save root, reload the service and verify the serial workspace.

Batch 39 verification: 21 added tests, final full suite 792 tests, 791 passed, 1 skipped, zero failures. Syntax, diff whitespace and strict OpenSpec checks passed. A browser import reproduced batch context overwriting the corrected root; the one-line recovery priority fix plus same-batch and next-chapter regressions passed. Browser reload then showed the corrected destination, preserved first five completed stages, an accurate failed-stage banner and enabled retry control. Idle service restarted as PID 29876, homepage and health HTTP 200. The affected legacy pipeline was backed up and only its operational save-root override changed; its missing revision output cannot be recovered and requires regeneration of that stage. No real model calls or three-chapter quality acceptance claim. Evidence: docs/novel-serial-save-recovery-20261023.md.

## 38. Live three-chapter ledger verification (2026-10-19)

- [ ] 38.1 Run the existing isolated three-chapter diagnostic with the current ledger, preserve prompts, prose, timings, assessments and actual settlements.
- [ ] 38.2 Audit physical handoffs, character knowledge, dates, source evidence and supersession against final prose and downstream loaded memory; reproduce and repair any observed implementation defects.
- [x] 38.3 Reverify affected behavior, finish or clearly account for all three chapters without bypassing quality gates, and document actual coverage and remaining editorial issues.
- [x] 38.4 Reproduce the live empty-conflict false block and ignore whole empty markers while preserving substantive conflicts.
- [x] 38.5 Reproduce excessive continuation merging, preserve rejected additions without replacing the draft, and constrain continuation prompts to the planned ending.
- [x] 38.6 Reproduce the missing overlength finding after malformed model review, retain a repairable length issue in local fallback, and verify it reaches revision without extra calls.
- [x] 38.7 Reproduce named opening chapter titles being measured as narration, preserve source line numbers with conservative title recognition, and remeasure real prose without rewriting its historical result.

2026-10-23 follow-up: three isolated live runs recorded 25 calls (Agnes 14, Deepseek 10, MiniMax 1), still 0/3 completed and zero settlements. Agnes and Deepseek stopped at chapter 1 quality gates; MiniMax failed before a completed first response. No gate was bypassed. Red/green fixes cover fallback overlength omission and named opening heading measurement. Offline replays do not generate new prose. Final suite: 771 tests, 770 passed, 1 skipped, zero failures. Tasks 38.1/38.2 remain open. Evidence: docs/novel-ledger-live-verification-20261023.md.

Batch 38 remains incomplete: real three-chapter ledger acceptance is 0/3 with zero settled events. Grok has 8 recorded calls, 3 timeouts; the latest revision timed out after 313881 ms before response headers. The alternate model's post-fix run resumed after a verified process interruption, then stopped at the first chapter's quality gate (21 recorded calls including 2 interrupted calls). Chapters 2 and 3 never started. Original reports, incomplete requests and rejected drafts remain preserved; no quality gate was bypassed. Red/green fixes cover empty conflict markers and overlong continuation retention. Focused 162 tests passed; full suite 768 tests, 767 passed, 1 skipped, zero failures; syntax and strict OpenSpec validation passed. Idle site started as PID 25064, homepage 200 and health ok. Details: docs/novel-ledger-live-verification-20261020.md. Tasks 38.1 and 38.2 remain open until actual settlements and downstream inheritance can be checked.

## Why

The current novel pipeline can identify serious continuity, pacing, and style defects during review, yet still mark a revision as successful when those semantic issues remain. A solo author needs saved drafts to remain recoverable while the system distinguishes a technically valid file from a chapter that is actually ready to publish across different project-defined writing styles.

## What Changes

- Turn review findings into a stable, server-owned issue ledger with identifiers and severity.
- Add independent semantic verification after revision, including evidence-backed resolution states for every reviewed issue.
- Allow at most two targeted revision/verification rounds, then save the best result without hiding unresolved problems.
- Calculate a server-owned publication status: `publish_ready`, `needs_work`, or `unassessed` for legacy results.
- Replace the misleading single novel score with format health, editorial quality, and retention potential results.
- Add an explicit prose-rhythm profile. Default long-form narration prefers connected prose and treats excessive micro-sentences or fragmented short paragraphs as a quality risk without penalizing dialogue, verse, system messages, or purposeful climax beats.
- Persist quality status, verification evidence, rhythm metrics, and unresolved issues in chapter metadata.
- Present the publication badge, three quality results, rhythm metrics, and issue ledger in the existing result and score UI.
- Preserve saving on all outcomes. A failed or invalid verifier marks the chapter `needs_work` with a retryable reason instead of discarding prose or claiming success.
- Reject verifier scores outside 0-100 instead of clamping malformed model output into a passing score.
- Keep ordinary single-newline short prose inside rhythm measurement unless it has explicit verse structure.
- Harden the local API-key file to current-user-only access, add anti-framing response headers, and give custom select triggers complete accessible names.
- Keep the existing seven-stage pipeline and legacy engines compatible; no publishing-platform account integration is added in this change.

## Capabilities

### New Capabilities

- `novel-quality-verification`: Stable review issue ledgers, semantic post-revision verification, bounded targeted repair, and server-owned publication readiness.
- `novel-prose-rhythm`: Style-aware deterministic rhythm analysis with a connected-prose default and explicit exceptions for purposeful short-form passages.
- `novel-quality-presentation`: Persistence and UI presentation of publication status, three quality results, issue evidence, and retryable verification failures.

### Modified Capabilities

None. This repository has no existing OpenSpec capability specifications.

## Impact

- Novel pipeline prompts, stage execution, quality-gate computation, and pipeline persistence.
- Novel prose inspection and length-control rules.
- Chapter metadata and history payloads through additive, backward-compatible fields.
- Existing score/result UI and novel execution state rendering.
- Local configuration-file permissions and common HTTP response headers.
- Node test fixtures and API/UI regression coverage.
- Model usage increases by one semantic verification call per completed revision, plus one bounded targeted repair and re-verification cycle only when major issues remain.

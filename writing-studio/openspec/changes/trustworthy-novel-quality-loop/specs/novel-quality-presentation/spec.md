## ADDED Requirements

### Requirement: Reader review status remains visible
The quality card SHALL show whether the independent reader check completed and display its escaped summary. Reader findings SHALL identify their source in the existing issue list. Older records SHALL be labeled as having no recorded reader review, and reader failures SHALL expose the existing re-verification action.

#### Scenario: Reader response is invalid or unavailable
- **WHEN** publication assessment contains a failed reader check
- **THEN** the quality card shows an incomplete check and permits re-verification while keeping saved prose available

#### Scenario: Reader summary contains markup
- **WHEN** a reader summary includes HTML-like text
- **THEN** the renderer displays escaped text rather than executing that markup

### Requirement: Additive quality assessment metadata
The pipeline revision state and saved chapter metadata SHALL persist a versioned quality assessment containing publication status, reason codes, assessment time, three quality results, length status, rhythm metrics, issue ledger, verifier validity, and verification attempt count. Existing metadata readers SHALL tolerate the field being absent.

#### Scenario: Assessed chapter is saved
- **WHEN** a revised chapter is saved after semantic verification
- **THEN** its metadata contains the complete versioned quality assessment

#### Scenario: Legacy chapter is loaded
- **WHEN** chapter metadata has no quality assessment
- **THEN** the chapter remains readable and is displayed as `unassessed`

### Requirement: Three distinct quality results
The UI SHALL display format health, editorial quality, and retention potential separately. It SHALL not collapse them into one authoritative novel-quality total.

#### Scenario: Strong formatting but weak retention
- **WHEN** format health is high and retention potential is below threshold
- **THEN** both results remain visible and the chapter is not described as generally high quality

### Requirement: Publication status is prominent and truthful
The result area SHALL display `自动检查通过`, `未通过自动检查`, or `尚未评估` according to server-owned status. Save success SHALL be presented independently from publication readiness. A passing quality summary SHALL count unresolved and partially resolved findings and explain that automatic acceptance is not human editorial approval. Persisted status values and thresholds SHALL remain unchanged.

#### Scenario: Needs-work save completes
- **WHEN** a `needs_work` revision is successfully saved
- **THEN** the UI confirms the save and simultaneously shows `未通过自动检查`

#### Scenario: Passing chapter retains two minor suggestions
- **WHEN** a publish_ready assessment contains two unresolved minor findings and any number of resolved findings
- **THEN** its quality summary says `自动检查通过，仍有 2 项建议` and retains all issue evidence

### Requirement: Evidence-oriented issue presentation
For every assessment issue, the UI SHALL show severity, category, requested fix, verification state, original evidence, revised evidence when present, and any remaining problem. Unresolved major issues SHALL appear before minor or resolved issues.

#### Scenario: Author inspects unresolved issue
- **WHEN** the author expands an unresolved issue
- **THEN** the UI shows enough original and revised evidence to locate the problem without reading raw pipeline JSON

### Requirement: Rhythm profile and metrics are visible
The serial writing controls SHALL expose the prose rhythm profile, default it to connected prose, and show short-sentence, micro-sentence, and consecutive-fragment metrics in the quality result.

#### Scenario: Connected profile fails
- **WHEN** connected-profile prose exceeds its fragmentation thresholds
- **THEN** the UI identifies which metric exceeded its limit and does not merely report a generic style failure

### Requirement: Semantic verification can be retried without rewriting
When semantic verification is unavailable or invalid, the UI SHALL offer a retry action that reassesses the stored final revision without automatically rewriting it.

#### Scenario: Author retries failed verification
- **WHEN** the author invokes retry for a saved revision with a retryable verification reason
- **THEN** the server verifies the same stored prose and updates assessment metadata without changing the prose

#### Scenario: Author manually saves before retrying verification
- **WHEN** the author manually saves a pipeline revision to one or more destinations and later retries semantic verification
- **THEN** the server retains those save references across restart and updates the corresponding assessment metadata using each destination's save root
- **AND** the saved prose remains unchanged

#### Scenario: Saved prose changes before assessment metadata is updated
- **WHEN** the saved chapter no longer matches the exact text submitted for verification
- **THEN** the server rejects the metadata update and preserves the existing prose and metadata

#### Scenario: Author overwrites an assessed chapter
- **WHEN** the chapter overwrite action changes the saved prose
- **THEN** all matching chapter metadata records become `unassessed`, discard their old score, and show the new prose preview
- **AND** metadata belonging to other chapters remains unchanged

### Requirement: Rhythm and task selectors retain accessible names
When the interface replaces a native select with a custom trigger, the trigger SHALL expose the field label and current selected value to assistive technology and SHALL remain keyboard operable.

#### Scenario: Screen reader reaches the rhythm selector
- **WHEN** the selected rhythm profile is connected prose
- **THEN** the replacement trigger has an accessible name equivalent to `叙述节奏：连贯叙事`

### Requirement: Local quality UI resists cross-site framing
The local studio server SHALL send response headers that prevent the writing interface from being embedded by another origin and SHALL retain MIME-sniffing protection.

#### Scenario: Studio page is served
- **WHEN** the browser loads the local studio HTML
- **THEN** the response includes `frame-ancestors 'none'`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`

### Requirement: Local API credentials use least-privilege file access
The server SHALL restrict its persisted model configuration to the current OS user and the operating-system service identity needed for recovery. It SHALL apply the restriction both to existing configuration at startup and to every subsequent configuration write.

#### Scenario: Existing Windows configuration is hardened
- **WHEN** the server starts with a model configuration inherited as readable by `CodexSandboxUsers`
- **THEN** the configuration ACL no longer grants those sandbox accounts access and retains full control for the current user and SYSTEM

### Requirement: Primary creation actions remain readable on mobile
At viewport widths of 720 pixels or less, the creation action bar SHALL stack its explanatory copy above the action buttons so neither column collapses below a readable width.

#### Scenario: Author opens creation on a narrow phone
- **WHEN** the creation workspace is rendered at a 390-pixel viewport width
- **THEN** the action explanation occupies the available content width, the buttons remain usable, and the page has no horizontal overflow

### Requirement: Terminal serial tasks release the busy interface
Pipeline polling SHALL clear execution busy state before rendering a terminal result and SHALL NOT adopt a late response for a different current task. Retry SHALL submit the current save destination, and task restoration SHALL prefer a validated operational destination override over the historical input snapshot.

#### Scenario: Revision fails during background execution
- **WHEN** polling receives the current task's failed revision
- **THEN** the banner describes failure and retry controls are enabled instead of displaying execution in progress

#### Scenario: A corrected destination is restored with a serial batch
- **WHEN** a task has an operational destination override but its original snapshot or saved batch context has the old directory
- **THEN** restoration and subsequent chapter context use the corrected directory without changing the historical input snapshot

### Requirement: Related editorial quotations remain visible
The quality card SHALL display supplied relatedEvidence quotations with HTML escaping, while preserving legacy issues without this field.

#### Scenario: Related prose contains HTML-like text
- **WHEN** the issue carries a quotation containing markup characters
- **THEN** the quotation appears as text and cannot create active HTML

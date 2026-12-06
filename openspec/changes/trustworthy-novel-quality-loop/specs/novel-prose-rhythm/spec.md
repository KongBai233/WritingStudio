## ADDED Requirements

### Requirement: Positive sample calibration
Writing, continuation, review and revision SHALL receive shared calibration guidance when project style or anchors are available. The guidance SHALL distinguish generic teaching examples from project canon, prefer approved anchors, and preserve the explicit rhythm profile. It SHALL explain connected action and perception rather than merely enforcing sentence lengths.

#### Scenario: Project provides an approved sample
- **WHEN** a stage loads the project's sample anchor
- **THEN** writing and verification prompts include calibration dimensions, the original sample, and instructions not to copy its facts or sentences

#### Scenario: Project has no sample
- **WHEN** the project has no style or sample files
- **THEN** existing writing remains available and no fabricated approved sample is introduced

### Requirement: Explicit prose rhythm profile
Every new novel pipeline SHALL carry one of the prose rhythm profiles `connected`, `balanced`, or `punchy`. The default SHALL be `connected`. Project style instructions and sample anchors SHALL inform semantic style verification, while the explicit profile SHALL control deterministic fragmentation limits.

#### Scenario: New pipeline uses connected prose by default
- **WHEN** the author does not select a prose rhythm profile
- **THEN** the pipeline stores and applies `connected`

#### Scenario: Author selects a different rhythm
- **WHEN** the author selects `balanced` or `punchy`
- **THEN** the pipeline persists and uses that profile without changing other project style instructions

### Requirement: Deterministic narrative rhythm metrics
The system SHALL measure visible sentence length, visible paragraph length, short narrative sentence ratio, micro-sentence ratio, and consecutive short-paragraph runs. A short narrative sentence SHALL contain at most 29 visible characters in connected mode and 18 in balanced or punchy mode; a micro-sentence SHALL contain at most 8 visible characters. A narrative paragraph within the profile's short-sentence character limit SHALL count as short even when it contains multiple sentences.

In measurement version 5, the connected short-sentence limit SHALL apply to sentences of at most 18 visible characters and sentences in short narrative paragraphs. Sentences in both groups SHALL count once. The unfiltered short-sentence ratio SHALL remain available for comparison. Balanced and punchy SHALL continue to apply their ratios to all measured sentences of at most 18 visible characters. The micro-sentence and consecutive-paragraph limits SHALL apply independently.

#### Scenario: Connected prose remains within limits
- **WHEN** non-dialogue narrative prose has at most 25% sentences counted toward the connected short-sentence limit, at most 8% micro-sentences, and no run of three or more independent short paragraphs
- **THEN** the connected rhythm gate passes

#### Scenario: Medium-short sentences occur in normal paragraphs
- **WHEN** 19-to-29-character sentences in longer narrative paragraphs bring the unfiltered short-sentence ratio above 25%, and every connected gating limit is met
- **THEN** the connected rhythm gate passes and the report shows both ratios

#### Scenario: Connected prose becomes fragmented
- **WHEN** any connected-profile fragmentation limit is exceeded in a chapter with enough narrative material to measure reliably
- **THEN** the system records a major `rhythm-fragmentation` issue and publication readiness cannot pass until it is resolved

### Requirement: Purposeful short-form exceptions
The rhythm analyzer SHALL exclude headings and SHALL separately classify predominantly dialogic lines, verse, system or interface messages, and purposeful climax beats so that legitimate short-form writing is not counted as ordinary fragmented narration.

#### Scenario: Opening chapter label includes a name
- **WHEN** the first nonempty line is a chapter, section or volume label followed by whitespace and a bounded name without sentence punctuation
- **THEN** it is excluded as a heading while prose evidence retains its original line numbers
- **AND** similar labels within the body or ordinary sentences mentioning a chapter remain measurable

#### Scenario: Rapid dialogue exchange
- **WHEN** a passage consists primarily of quoted dialogue with short replies
- **THEN** those replies do not inflate the narrative short-sentence ratio

#### Scenario: Ordinary short lines are not verse
- **WHEN** eight or more short narrative sentences are separated only by single line breaks and have no explicit verse structure
- **THEN** the analyzer measures them as narrative and the selected rhythm thresholds still apply

#### Scenario: Explicit verse remains excluded
- **WHEN** short lines are contained in an explicitly marked poem or verse block
- **THEN** those lines are reported as excluded special-form content rather than fragmented narration

#### Scenario: Purposeful climax fragments remain local
- **WHEN** a short-fragment run is localized to a clear action climax and surrounding narration remains connected
- **THEN** semantic verification may classify it as purposeful rather than a rhythm defect
- **AND** deterministic measurement excludes at most one pair per chapter, never every repeated pair of short paragraphs

### Requirement: Connected prose guidance throughout generation
Generation, continuation, semantic verification, and targeted revision SHALL share explicit rhythm instructions that organize action, perception, and causality into connected narration, state the selected numeric limits, and prohibit mechanically joining punctuation or adding filler. Cinematic or humanizing instructions SHALL not override these limits.

#### Scenario: Model generates or revises a chapter
- **WHEN** any prose-generation or revision prompt is constructed
- **THEN** it includes the explicit connected-narration rules rather than only the profile name

### Requirement: Unresolved fragmentation stops progression
After at most two revision passes, a revision with rhythm fragmentation SHALL be retained with `needs_work` and block settlement and automatic next-chapter progression. Draft saving SHALL remain available. Deterministic fragmentation SHALL still receive targeted repair when semantic verification is unavailable or invalid.

#### Scenario: Final revision remains fragmented
- **WHEN** the second revision still fails its rhythm profile
- **THEN** the pipeline stops at revision with a readable pending-repair message, retains the prose, and does not proceed to settlement

### Requirement: Style-aware rhythm repair
When a rhythm defect is targeted for repair, the model SHALL restore logical and sensory continuity without mechanically joining unrelated clauses, adding filler, changing story facts, or flattening the project style.

#### Scenario: Fragmented narration is repaired
- **WHEN** several micro-paragraphs describe one continuous action and perception chain
- **THEN** the repair recomposes that chain into coherent prose while preserving the action, viewpoint, and emphasis

### Requirement: Rhythm profile thresholds remain distinct
The system SHALL apply more permissive deterministic thresholds for `balanced` and `punchy` than for `connected`, while still reporting extreme fragmentation within the selected profile.

#### Scenario: Punchy profile permits intentional density
- **WHEN** a punchy chapter exceeds connected limits but remains within punchy limits
- **THEN** rhythm does not block publication readiness solely for failing connected limits
### Requirement: Mixed dialogue preserves measurable narration
Rhythm measurement SHALL exclude balanced quoted utterances and adjacent speech-attribution-only fragments, including a standalone tone description introducing a quotation, while retaining substantive narration in the same line. Ordinary quoted terms and unmatched quotes SHALL NOT erase narration. Failing rhythm reports SHALL include bounded original narrative examples from the detected violations with source line numbers. Historical reports SHALL keep the values and rules recorded at their assessment.

#### Scenario: Dialogue follows a long narrative sentence
- **WHEN** a line contains a long narrative sentence followed by a short spoken question
- **THEN** the spoken question and its closing quote are not counted as short narrative sentences

#### Scenario: Narration lies between two utterances
- **WHEN** a line begins and ends with quoted speech and contains narration between them
- **THEN** the intervening narration remains measurable

#### Scenario: Repair requires additional scene detail
- **WHEN** targeted revision is asked to repair rhythm or length
- **THEN** it receives located narrative evidence and the current length with the same lower and upper bounds enforced by the server

#### Scenario: Plain-text chapter label precedes prose
- **WHEN** a standalone chapter, section or volume label such as 第1章 precedes the narrative without Markdown markup
- **THEN** measurement version 3 excludes the label, preserves real evidence line numbers and still measures ordinary sentences mentioning chapters
- **AND** historical version 2 measurements and unchanged quality thresholds are preserved

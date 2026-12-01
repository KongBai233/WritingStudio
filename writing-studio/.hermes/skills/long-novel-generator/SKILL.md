---
name: long-novel-generator
description: Use when generating long novels from seed ideas, developing serial fiction through 创意发酵, 五阶段工作流, character_state.yaml, world_state.yaml, and chapter-by-chapter continuation.
---

# Long Novel Generator

## Core Use

Use this when a long novel starts from a seed idea and needs to become a repeatable serial workflow. Move from premise to world, characters, local chapter blueprint, chapter prose, and state updates without losing continuity.

## 五阶段工作流

### 阶段一：创意发酵

- Expand the seed into a durable story engine: protagonist desire, central wound, external pressure, genre promise, antagonist force, and serial hook.
- Produce a Core Seed in one paragraph plus 5-8 usable premise variants.
- Choose the variant with the strongest repeatable conflict, not the fanciest setting.

### 阶段二：架构与世界观搭建

- Define protagonist, key allies, key opponents, relationship tensions, and value conflicts.
- Build only world rules that affect plot choices, power limits, social pressure, costs, or mysteries.
- Initialize character_state.yaml and world_state.yaml with stable facts, mutable states, and open questions.

### 阶段三：局部蓝图生成

- Plan the next 3-5 chapters, not the whole book in excessive detail.
- For each chapter, specify goal, conflict, reveal, emotional turn, hook, and state changes.
- Keep each chapter causally linked to the previous one.

### 阶段四：单章正文写作

- Read global summary, recent chapter summary, character_state.yaml, world_state.yaml, and current chapter goal before writing.
- Draft the chapter body directly when asked for prose.
- Maintain scene momentum: concrete action, visible pressure, dialogue with subtext, and a closing hook.

### 阶段五：定稿与状态更新

- Record what changed after the chapter: facts, relationships, resources, injuries, secrets, promises, and threats.
- Update character_state.yaml, world_state.yaml, hook ledger, and global summary.
- End with a compact handoff for the next chapter.

## Guardrails

- Do not reset character motivation between chapters.
- Do not invent a solution that ignores established costs.
- Prefer one strong chapter problem over many decorative events.

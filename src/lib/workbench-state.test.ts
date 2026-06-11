import { describe, expect, it } from "vitest";
import { getChapterPlanGateState, getNextChapterState, getReviewLearningState } from "./workbench-state";

describe("chapter plan gate state", () => {
  it("requires an active novel and a confirmed plan before drafting", () => {
    expect(
      getChapterPlanGateState({
        activeSlug: null,
        busy: "",
        planMarkdown: "",
        confirmedPlanMarkdown: "",
      }),
    ).toMatchObject({
      canDraft: false,
      status: "missing-novel",
    });

    expect(
      getChapterPlanGateState({
        activeSlug: "test-novel",
        busy: "",
        planMarkdown: "",
        confirmedPlanMarkdown: "",
      }),
    ).toMatchObject({
      canDraft: false,
      status: "missing-plan",
    });
  });

  it("requires explicit confirmation after a plan is generated", () => {
    const state = getChapterPlanGateState({
      activeSlug: "test-novel",
      busy: "",
      planMarkdown: "# Chapter 1\n\nGenerated plan",
      confirmedPlanMarkdown: "",
    });

    expect(state).toMatchObject({
      canDraft: false,
      status: "pending-confirmation",
    });
    expect(state.message).toContain("确认章节规格");
  });

  it("blocks drafting when the visible plan no longer matches the confirmed plan", () => {
    const state = getChapterPlanGateState({
      activeSlug: "test-novel",
      busy: "",
      planMarkdown: "# Chapter 1\n\nChanged plan",
      confirmedPlanMarkdown: "# Chapter 1\n\nConfirmed plan",
    });

    expect(state).toMatchObject({
      canDraft: false,
      status: "changed",
    });
    expect(state.message).toContain("重新规划");
  });

  it("allows drafting only when the confirmed plan is visible and no action is busy", () => {
    expect(
      getChapterPlanGateState({
        activeSlug: "test-novel",
        busy: "",
        planMarkdown: "# Chapter 1\n\nConfirmed plan",
        confirmedPlanMarkdown: "# Chapter 1\n\nConfirmed plan",
      }),
    ).toMatchObject({
      canDraft: true,
      status: "ready",
    });

    expect(
      getChapterPlanGateState({
        activeSlug: "test-novel",
        busy: "生成正文",
        planMarkdown: "# Chapter 1\n\nConfirmed plan",
        confirmedPlanMarkdown: "# Chapter 1\n\nConfirmed plan",
      }),
    ).toMatchObject({
      canDraft: false,
      status: "busy",
    });
  });

  it("describes how review results feed the learning memory", () => {
    expect(
      getReviewLearningState({
        status: "BLOCKED",
        requiredFixes: ["remove meta narration", "repair canon conflict"],
      }),
    ).toMatchObject({
      tone: "blocked",
      message: "BLOCKED：2 个必修问题已沉淀到本书 Skill Memory。",
    });

    expect(
      getReviewLearningState({
        status: "PASSED",
        requiredFixes: [],
      }),
    ).toMatchObject({
      tone: "passed",
      message: "PASSED：本章可推进，审稿经验会随通过记录进入后续记忆。",
    });
  });

  it("resets chapter workspace state when moving to the next chapter", () => {
    expect(
      getNextChapterState({
        chapterNumber: 3,
        chapterGoal: "Current goal",
      }),
    ).toEqual({
      chapterNumber: 4,
      chapterGoal: "",
      chapterPlanMarkdown: "",
      confirmedChapterPlanMarkdown: "",
      draft: "",
      reviewReport: null,
      acceptedChapter: null,
    });
  });
});

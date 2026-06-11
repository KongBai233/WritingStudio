export type ChapterPlanGateStatus =
  | "missing-novel"
  | "missing-plan"
  | "pending-confirmation"
  | "changed"
  | "busy"
  | "ready";

export type ChapterPlanGateState = {
  canDraft: boolean;
  status: ChapterPlanGateStatus;
  message: string;
};

export type ReviewLearningState = {
  tone: "blocked" | "passed";
  message: string;
};

export type NextChapterState = {
  chapterNumber: number;
  chapterGoal: string;
  chapterPlanMarkdown: string;
  confirmedChapterPlanMarkdown: string;
  draft: string;
  reviewReport: null;
  acceptedChapter: null;
};

export function getChapterPlanGateState(input: {
  activeSlug: string | null | undefined;
  busy: string;
  planMarkdown: string;
  confirmedPlanMarkdown: string;
}): ChapterPlanGateState {
  if (!input.activeSlug) {
    return {
      canDraft: false,
      status: "missing-novel",
      message: "先选择或创建作品。",
    };
  }

  const visiblePlan = input.planMarkdown.trim();
  const confirmedPlan = input.confirmedPlanMarkdown.trim();
  if (!visiblePlan) {
    return {
      canDraft: false,
      status: "missing-plan",
      message: "先生成并确认章节规划，再起草正文。",
    };
  }

  if (!confirmedPlan) {
    return {
      canDraft: false,
      status: "pending-confirmation",
      message: "请确认章节规格后再起草正文。",
    };
  }

  if (visiblePlan !== confirmedPlan) {
    return {
      canDraft: false,
      status: "changed",
      message: "当前规划已偏离后端确认版；请重新规划，或恢复确认版后再起草。",
    };
  }

  if (input.busy) {
    return {
      canDraft: false,
      status: "busy",
      message: `正在执行：${input.busy}`,
    };
  }

  return {
    canDraft: true,
    status: "ready",
    message: "章节规划已确认，可以进入正文起草。",
  };
}

export function getReviewLearningState(input: {
  status: "PASSED" | "BLOCKED";
  requiredFixes: string[];
}): ReviewLearningState {
  if (input.status === "BLOCKED") {
    return {
      tone: "blocked",
      message: `BLOCKED：${input.requiredFixes.length} 个必修问题已沉淀到本书 Skill Memory。`,
    };
  }

  return {
    tone: "passed",
    message: "PASSED：本章可推进，审稿经验会随通过记录进入后续记忆。",
  };
}

export function getNextChapterState(input: {
  chapterNumber: number;
  chapterGoal: string;
}): NextChapterState {
  return {
    chapterNumber: input.chapterNumber + 1,
    chapterGoal: "",
    chapterPlanMarkdown: "",
    confirmedChapterPlanMarkdown: "",
    draft: "",
    reviewReport: null,
    acceptedChapter: null,
  };
}

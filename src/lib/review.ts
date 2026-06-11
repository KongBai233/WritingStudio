export type ReviewIssue = {
  severity: "P0" | "P1" | "P2";
  message: string;
};

export type AgentReview = {
  agent: string;
  score: number;
  issues: ReviewIssue[];
  suggestions: string[];
};

export type MergedReviewReport = {
  status: "PASSED" | "BLOCKED";
  score: number;
  agents: AgentReview[];
  requiredFixes: string[];
  suggestions: string[];
};

const PASSING_SCORE = 85;

export function mergeReviewReports(agents: AgentReview[]): MergedReviewReport {
  if (agents.length === 0) {
    return {
      status: "BLOCKED",
      score: 0,
      agents,
      requiredFixes: ["缺少审稿 agent 结果。"],
      suggestions: [],
    };
  }

  const average = Math.round(agents.reduce((sum, item) => sum + item.score, 0) / agents.length);
  const p0Issues = agents.flatMap((agent) =>
    agent.issues.filter((issue) => issue.severity === "P0").map((issue) => issue.message),
  );
  const lowScoreIssues = agents
    .filter((agent) => agent.score < PASSING_SCORE)
    .map((agent) => `${agent.agent} 评分 ${agent.score}，低于 ${PASSING_SCORE}。`);

  const requiredFixes = [...p0Issues, ...lowScoreIssues];

  return {
    status: requiredFixes.length === 0 ? "PASSED" : "BLOCKED",
    score: average,
    agents,
    requiredFixes,
    suggestions: agents.flatMap((agent) => agent.suggestions),
  };
}

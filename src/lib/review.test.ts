import { describe, expect, it } from "vitest";
import { mergeReviewReports } from "./review";

describe("review report aggregation", () => {
  it("blocks a chapter when any agent reports a P0 issue", () => {
    const report = mergeReviewReports([
      {
        agent: "continuity",
        score: 92,
        issues: [],
        suggestions: ["保留章尾钩子。"],
      },
      {
        agent: "anti-ai",
        score: 84,
        issues: [{ severity: "P0", message: "出现助手式总结句。" }],
        suggestions: ["删掉总结，改成动作收束。"],
      },
    ]);

    expect(report.status).toBe("BLOCKED");
    expect(report.score).toBe(88);
    expect(report.requiredFixes).toContain("出现助手式总结句。");
  });

  it("passes only when every agent score clears the quality threshold", () => {
    const report = mergeReviewReports([
      { agent: "voice", score: 90, issues: [], suggestions: [] },
      { agent: "plot", score: 88, issues: [], suggestions: [] },
    ]);

    expect(report.status).toBe("PASSED");
    expect(report.score).toBe(89);
  });
});

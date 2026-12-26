import { expect, it } from "vitest";
import { metrics, type Trial } from "./retrievalMetrics";
const trial = (gold: string[], ids: string[]) =>
  ({
    q: "q",
    gold,
    vector_used: false,
    enhanced: [],
    baseline: ids.map((id, seq) => ({
      id,
      seq,
      filename: "doc",
      document_id: "d",
      text: "body",
      bm25_rank: null,
      vector_rank: null,
    })),
  }) satisfies Trial;
it("skips unlabelled questions and reports no score without labels", () => {
  expect(metrics([trial([], ["a"])], "baseline")).toBeNull();
});
it("averages per-question recall and reciprocal rank, including misses", () => {
  const all = [
    trial(["a", "b"], ["x", "a", "a", "y", "z", "b"]),
    trial(["b"], []),
    trial([], []),
  ];
  expect(metrics(all, "baseline")).toEqual({ n: 2, recall: 0.25, mrr: 0.25 });
  expect(metrics(all, "enhanced")).toEqual({ n: 2, recall: 0, mrr: 0 });
});

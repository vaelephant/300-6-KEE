import type { Comparison } from "../api";

export type Trial = Comparison & { q: string; gold: string[] };

export function metrics(trials: Trial[], side: "baseline" | "enhanced") {
  let recall = 0,
    reciprocal = 0,
    n = 0;
  for (const trial of trials) {
    const gold = new Set(trial.gold);
    if (!gold.size) continue;
    const ids = trial[side].slice(0, 5).map((hit) => hit.id);
    const rank = ids.findIndex((id) => gold.has(id));
    recall += new Set(ids.filter((id) => gold.has(id))).size / gold.size;
    if (rank >= 0) reciprocal += 1 / (rank + 1);
    n++;
  }
  return n ? { n, recall: recall / n, mrr: reciprocal / n } : null;
}

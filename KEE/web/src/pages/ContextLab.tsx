import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ChunkFull } from "../api";
import { lang } from "../i18n";
import { Button, Dialog, Input } from "../ui";
import { metrics, type Trial } from "./retrievalMetrics";

const t = (zh: string, en: string) => (lang === "zh" ? zh : en);

export function ChunkInspector({ chunk: c }: { chunk: ChunkFull }) {
  const [open, setOpen] = useState(false);
  if (c.chunk_tokens == null) return null;
  return (
    <div className="mt-4 border-t border-line pt-3 whitespace-normal text-small text-ink-2">
      <div className="flex items-center flex-wrap gap-3">
        <span className="u-num">{c.chunk_tokens} Tokens</span>
        <span>
          {c.dimensions
            ? t(`${c.dimensions} 维`, `${c.dimensions} dimensions`)
            : "BM25"}
        </span>
        <span>
          {t("字符区间", "Character range")} [{c.char_start}, {c.char_end})
        </span>
        <Button
          className="ml-auto"
          variant="ghost"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t("收起", "Close") : t("切片详情", "Inspect chunk")}
        </Button>
      </div>
      {open && (
        <div className="space-y-3 mt-3">
          <div className="break-all u-num">ID · {c.id}</div>
          <div>
            {t("AI 上下文 · 仅用于检索", "AI context · retrieval only")}
          </div>
          <p className="whitespace-pre-wrap text-ink">
            {c.context_prefix || t("当前使用原文切片", "Using original chunk")}
          </p>
          <div>
            {t("检索文本", "Indexed text")} · {c.retrieval_tokens} Tokens ·{" "}
            {c.enhanced_vector
              ? t("增强向量", "Context vector")
              : c.dimensions
                ? t("原始向量", "Original vector")
                : t("无向量", "No vector")}
          </div>
          <p className="whitespace-pre-wrap text-ink">
            {c.context_prefix}
            {c.text}
          </p>
        </div>
      )}
    </div>
  );
}

type Gold = Record<string, string>;
function Labels({
  kb,
  gold,
  change,
}: {
  kb: string;
  gold: Gold;
  change: (g: Gold) => void;
}) {
  const [filter, setFilter] = useState("");
  const [doc, setDoc] = useState("");
  const [offset, setOffset] = useState(0);
  const docs = useQuery({
    queryKey: ["documents", kb, "gold", filter, offset],
    queryFn: () => api.documents(kb, { q: filter, limit: 8, offset }),
  });
  const detail = useQuery({
    queryKey: ["docDetail", doc],
    queryFn: () => api.documentDetail(doc),
    enabled: !!doc,
  });
  return (
    <div className="space-y-2 py-2">
      <Input
        placeholder={t("按文件名查找标准答案", "Find source by filename")}
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setOffset(0);
          setDoc("");
        }}
      />
      <div className="flex flex-wrap gap-1">
        {docs.data?.docs.map((d) => (
          <Button
            key={d.id}
            size="sm"
            variant={doc === d.id ? "secondary" : "ghost"}
            disabled={d.status !== "ready"}
            onClick={() => setDoc(d.id)}
          >
            {d.filename}
          </Button>
        ))}
        {offset > 0 && (
          <Button size="sm" onClick={() => setOffset(offset - 8)}>
            ←
          </Button>
        )}
        {(docs.data?.total ?? 0) > offset + 8 && (
          <Button size="sm" onClick={() => setOffset(offset + 8)}>
            →
          </Button>
        )}
      </div>
      {(docs.error || detail.error) && (
        <p className="text-danger">{(docs.error || detail.error)?.message}</p>
      )}
      <div className="max-h-64 overflow-y-auto divide-y divide-line">
        {detail.data?.chunks.map((c) => (
          <div key={c.id} className="py-2 flex gap-3 items-start">
            <Button
              size="sm"
              aria-pressed={!!gold[c.id]}
              onClick={() => {
                const g = { ...gold };
                if (g[c.id]) delete g[c.id];
                else
                  g[c.id] = detail.data.document.filename + " #" + (c.seq + 1);
                change(g);
              }}
            >
              {gold[c.id] ? "✓" : "+"} #{c.seq + 1}
            </Button>
            <p className="whitespace-pre-wrap break-words min-w-0">{c.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ContextLab({ kb, initial }: { kb: string; initial: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmLevel, setConfirmLevel] = useState<number | null>(null);
  const [q, setQ] = useState(initial);
  const [gold, setGold] = useState<Gold>({});
  const [labels, setLabels] = useState(false);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [selected, setSelected] = useState(0);
  const status = useQuery({
    queryKey: ["documents", kb, "contextStatus"],
    queryFn: () => api.contextStatus(kb),
    refetchInterval: (r) => (r.state.data?.pending ? 3000 : false),
  });
  const s = status.data;
  const configure = useMutation({
    mutationFn: (level: number) => api.setContext(kb, level),
    onSuccess: () => {
      setTrials([]);
      setSelected(0);
      for (const key of [["documents", kb], ["search", kb], ["docDetail"]])
        qc.invalidateQueries({ queryKey: key });
    },
  });
  const run = useMutation({
    mutationFn: async (input: { q: string; gold: string[] }) => ({
      ...input,
      ...(await api.compareContext(kb, input.q)),
    }),
    onSuccess: (r) => {
      setTrials((old) => [r, ...old.filter((x) => x.q !== r.q)]);
      setSelected(0);
      setGold({});
      setLabels(false);
    },
  });
  const trial = trials[selected];
  const error = status.error || configure.error || run.error;
  const levels = [
    t("基础", "Original"),
    t("文档与章节", "Document & section"),
    t("逐切片增强", "Per chunk"),
  ];
  return (
    <section className="mb-4 border border-line rounded-panel bg-surface text-small">
      <div className="flex flex-wrap gap-3 items-center p-3">
        <strong className="font-medium">
          {t("上下文增强检索", "Contextual retrieval")}
        </strong>
        {s && (
          <span className="text-ink-2">
            L{s.level} · {levels[s.level]}{" "}
            {s.level > 0 &&
              ` · ${s.ready}/${s.total} ${t("已增强", "enhanced")}`}
          </span>
        )}
        {!!s?.pending && (
          <span>
            {s.pending} {t("待完成", "pending")}
          </span>
        )}
        {!!s?.failed && (
          <span className="text-danger">
            {s.failed} {t("失败", "failed")}
          </span>
        )}
        <Button
          className="ml-auto"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open
            ? t("收起", "Close")
            : t("增强设置与检索评测", "Settings & evaluation")}
        </Button>
      </div>
      {open && (
        <div className="border-t border-line p-4 space-y-4">
          <Dialog
            open={confirmLevel !== null}
            onOpenChange={(v) => {
              if (!v) setConfirmLevel(null);
            }}
            closeLabel={t("关闭", "Close")}
            title={
              t("启用上下文增强", "Enable contextual retrieval") +
              " · L" +
              confirmLevel
            }
            description={t(
              "存量和新增文档内容将发送给工作区配置的模型，可能产生模型费用。L2 会为每个切片单独调用模型。",
              "Existing and future content will be sent to workspace models and may incur charges. L2 adds a model call per chunk.",
            )}
            footer={
              <>
                <Button onClick={() => setConfirmLevel(null)}>
                  {t("取消", "Cancel")}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    if (confirmLevel) configure.mutate(confirmLevel);
                    setConfirmLevel(null);
                  }}
                >
                  {t("确认加工", "Start processing")}
                </Button>
              </>
            }
          />
          {s?.admin && (
            <>
              <div className="flex flex-wrap gap-2">
                {levels.map((name, i) => (
                  <Button
                    key={i}
                    size="sm"
                    variant={i === s.level ? "primary" : "secondary"}
                    disabled={
                      configure.isPending ||
                      run.isPending ||
                      (i === s.level &&
                        (!i || s.pending > 0 || s.ready === s.total))
                    }
                    onClick={() => {
                      if (i) setConfirmLevel(i);
                      else configure.mutate(0);
                    }}
                  >
                    L{i} · {name}
                    {i === s.level && i > 0 && !s.pending && s.ready < s.total
                      ? t(" · 补算", " · Retry")
                      : ""}
                  </Button>
                ))}
              </div>
              <p className="text-ink-2">
                {t(
                  "L1 生成文档和章节摘要。L2 另为每个切片生成背景。切回 L0 立即使用原文索引。生成失败可检查模型配置后补算。",
                  "L1 summarizes documents and sections. L2 adds per-chunk context. L0 restores original search. Check model settings before retrying.",
                )}
              </p>
            </>
          )}
          <div className="border-t border-line pt-4 space-y-3">
            <div className="font-medium">
              {t("检索效果评测", "Retrieval evaluation")} · Top 5
            </div>
            <p className="text-ink-2">
              {t(
                "每次对比计两次检索。先选标准切片可计算指标，未标注的问题只展示排名。结果仅保留在当前页面，同一问题重测会覆盖旧结果。",
                "Two searches per question. Select relevant chunks for scoring. Results stay on this page and repeated questions replace earlier runs.",
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                className="flex-1"
                value={q}
                maxLength={2000}
                placeholder={t("输入评测问题", "Evaluation question")}
                onChange={(e) => setQ(e.target.value)}
              />
              <Button
                disabled={run.isPending}
                onClick={() => setLabels(!labels)}
              >
                {t("标准切片", "Relevant chunks")} · {Object.keys(gold).length}
              </Button>
              <Button
                variant="primary"
                disabled={
                  run.isPending ||
                  !q.trim() ||
                  !s?.ready ||
                  !!s.pending ||
                  configure.isPending
                }
                busy={run.isPending}
                onClick={() =>
                  run.mutate({ q: q.trim(), gold: Object.keys(gold) })
                }
              >
                {t("对比检索", "Compare")}
              </Button>
            </div>
            {!s?.ready && (
              <p className="text-ink-2">
                {t(
                  "请先由管理员启用 L1 或 L2，等待文档增强完成。",
                  "Enable L1 or L2 as an admin and wait for processing.",
                )}
              </p>
            )}
            {labels && <Labels kb={kb} gold={gold} change={setGold} />}
            {Object.entries(gold).map(([id, name]) => (
              <Button
                size="sm"
                key={id}
                onClick={() => {
                  const g = { ...gold };
                  delete g[id];
                  setGold(g);
                }}
              >
                {name} ×
              </Button>
            ))}
          </div>
          {error && (
            <div role="alert" className="text-danger">
              {error.message}
            </div>
          )}
          {trial && (
            <>
              <div className="flex flex-wrap gap-2">
                {trials.map((r, i) => (
                  <Button
                    size="sm"
                    key={r.q}
                    variant={selected === i ? "secondary" : "ghost"}
                    onClick={() => setSelected(i)}
                  >
                    Q{i + 1}
                  </Button>
                ))}
              </div>
              <p className="break-words">
                {trial.q} · {trial.vector_used ? "BM25 + Vector" : "BM25"}
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                {(["baseline", "enhanced"] as const).map((side) => {
                  const m = metrics(trials, side);
                  return (
                    <div key={side} className="min-w-0 space-y-2">
                      <div className="font-medium">
                        {side === "baseline"
                          ? t("原文检索", "Original")
                          : t("增强检索", "Enhanced")}
                      </div>
                      {m && (
                        <div className="text-ink-2 u-num">
                          {t("均值", "Mean")} · n={m.n} · Recall@5{" "}
                          {(m.recall * 100).toFixed(1)}% · MRR@5{" "}
                          {m.mrr.toFixed(3)}
                        </div>
                      )}
                      {!trial[side].length && <p>{t("无命中", "No hits")}</p>}
                      {trial[side].map((h, i) => (
                        <Link
                          key={h.id}
                          to="/kb/$kbId/doc/$docId"
                          params={{ kbId: kb, docId: h.document_id }}
                          search={{ chunk: h.id }}
                          className="block rounded-control border border-line p-3 u-hover-ink"
                        >
                          <p className="truncate">
                            {i + 1} · {trial.gold.includes(h.id) ? "✓ " : ""}
                            {h.filename} #{h.seq + 1}
                          </p>
                          <p className="text-ink-2 text-fine py-1">
                            BM25 {h.bm25_rank ?? "—"} · Vector{" "}
                            {h.vector_rank ?? "—"}
                          </p>
                          <p className="line-clamp-3 break-words">{h.text}</p>
                        </Link>
                      ))}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

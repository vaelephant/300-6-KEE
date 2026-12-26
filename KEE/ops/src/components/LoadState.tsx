export function LoadState({
  error,
  requestId,
  empty,
  onRetry,
}: {
  error?: string;
  requestId?: string;
  empty?: boolean;
  onRetry?: () => void;
}) {
  if (error) {
    return (
      <div className="rounded-xl border border-[var(--line)] p-4 text-sm">
        <div>{error}</div>
        {requestId ? <div className="mt-1 text-[var(--ink-2)]">requestId: {requestId}</div> : null}
        {onRetry ? (
          <button className="mt-3 rounded-md border border-[var(--line)] px-2 py-1" onClick={onRetry}>
            重试
          </button>
        ) : null}
      </div>
    );
  }
  if (empty) {
    return <div className="text-sm text-[var(--ink-2)]">没有匹配结果。可清除筛选后重试。</div>;
  }
  return <div className="h-24 animate-pulse rounded-xl bg-[var(--surface-2)]" />;
}

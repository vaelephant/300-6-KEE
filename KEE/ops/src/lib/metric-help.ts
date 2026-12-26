export const METRIC_HELP: Record<string, { definition: string; source: string }> = {
  tenants: { definition: "当前仍存在的组织行数，含停用与无调用组织。", source: "kee_ops.v_tenants" },
  newTenants: { definition: "区间内按 organizations.created_at 新增的组织。硬删除无法恢复历史。", source: "kee_ops.v_tenants" },
  activeTenants: { definition: "区间内至少一次准入检索或已记录模型调用的去重组织，标为资源活跃。", source: "kee_ops.v_daily" },
  monthSearches: { definition: "本月上海自然月的准入检索次数。", source: "kee_ops.v_daily" },
  sourceTokens: { definition: "就绪且未删除文档的 cl100k_base 原文 Token；未测单独计数。", source: "kee_ops.v_kb_assets" },
  billedStorage: { definition: "resource_space 计费字节，含回收站，不是物理磁盘占用。", source: "kee_ops.mv_space" },
};

export function metricTitle(id: string, range?: { from?: string; to?: string; asOf?: string }) {
  const help = METRIC_HELP[id];
  if (!help) return undefined;
  const window = range?.from && range?.to ? ` 时间 ${range.from} 至 ${range.to}` : "";
  const asOf = range?.asOf ? ` 更新 ${range.asOf}` : "";
  return `${help.definition}${window} 来源 ${help.source}${asOf}`;
}

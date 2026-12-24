import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ResourcePlan, type ResourceSnapshot } from "../api";
import { lang, S } from "../i18n";
import { Button, Checkbox, Dialog, Input, LinkButton, SearchSelect, SettingsCard, Table, THead, TBody, Tr, Th, Td } from "../ui";

const t = (zh:string,en:string) => lang === "zh" ? zh : en;
const names = {
  storage_bytes:t("存储空间 (MiB)","Storage (MiB)"),
  documents:t("文档数","Documents"), bases:t("知识库数","Bases"),
  file_bytes:t("单文件 (MiB)","Per file (MiB)"), searches:t("每月检索","Monthly searches"),
  concurrency:t("API 并发","Concurrency"),
};
const fields = Object.keys(names) as (keyof typeof names)[];
const scale = (field:string) => field.endsWith("_bytes") ? 1048576 : 1;
const blank:ResourcePlan = {code:"",name:"",storage_bytes:null,documents:null,bases:null,file_bytes:null,searches:null,concurrency:null,history:false,revision:0};
const usePlans = () => useQuery({queryKey:["resourcePlans"],queryFn:api.resourcePlans});

export function Plans() {
  const plans = usePlans();
  const [draft,setDraft] = useState<ResourcePlan|null>(null);
  const cache = useQueryClient();
  const save = useMutation({mutationFn:api.savePlan,onSuccess:()=>{
    setDraft(null);
    void cache.invalidateQueries({queryKey:["resourcePlans"]});
    void cache.invalidateQueries({queryKey:["resources"]});
  }});
  function edit(p:ResourcePlan) {save.reset(); setDraft(p);}
  return <SettingsCard title={t("资源套餐","Resource plans")} hint={t("更改立即影响使用该套餐的租户。空白表示不限，0 表示不允许新增。","Changes apply to all subscribers. Blank means unlimited. Zero blocks additions.")}>
    <div className="overflow-x-auto">
      <Table><THead><Tr><Th>{t("套餐","Plan")}</Th>{fields.map(f=><Th key={f}>{names[f]}</Th>)}<Th /></Tr></THead>
        <TBody>{plans.data?.map(p=><Tr key={p.code}><Td>{p.name}</Td>
          {fields.map(f=><Td key={f}>{p[f] == null ? "∞" : (p[f]/scale(f)).toLocaleString()}</Td>)}
          <Td>{p.code !== "legacy" && <LinkButton onClick={()=>edit(p)}>{t("编辑","Edit")}</LinkButton>}</Td>
        </Tr>)}</TBody>
      </Table>
    </div>
    {plans.error && <p role="alert">{plans.error.message}</p>}
    <LinkButton onClick={()=>edit(blank)}>{t("新增套餐","New plan")}</LinkButton>
    <Dialog open={!!draft} title={t("套餐权益","Plan limits")} closeLabel={S.ui.close} onOpenChange={v=>{if(!v)setDraft(null);}}>
      {draft && <form className="space-y-4" onSubmit={e=>{e.preventDefault(); save.mutate(draft);}}>
        <div className="grid grid-cols-2 gap-3">
          <label>{t("标识","Code")}<Input disabled={draft.revision>0} required pattern="[a-z][a-z0-9_]{0,31}" value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/></label>
          <label>{t("名称","Name")}<Input required maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          {fields.map(f=><label key={f} className="text-small">{names[f]}
            <Input type="number" min={f==="concurrency"?1:0} step={scale(f)>1?"any":1} placeholder="∞"
              value={draft[f]==null?"":draft[f]/scale(f)}
              onChange={e=>setDraft({...draft,[f]:e.target.value===""?null:Math.round(Number(e.target.value)*scale(f))})}/>
          </label>)}
        </div>
        <Checkbox checked={draft.history} onChange={history=>setDraft({...draft,history})} label={t("存储空间计入历史版本","Include historical versions")}/>
        {save.error && <p role="alert">{save.error.message}</p>}
        <Button type="submit" disabled={save.isPending}>{t("保存并生效","Apply")}</Button>
      </form>}
    </Dialog>
  </SettingsCard>;
}

function Usage({data}:{data:ResourceSnapshot}) {
  const {plan:p,space:s,usage:u}=data;
  const rows = [
    [names.storage_bytes,s.storage_bytes,p.storage_bytes,1048576],
    [names.documents,s.documents,p.documents,1],[names.bases,s.bases,p.bases,1],[names.searches,u.searches,p.searches,1],
  ] as const;
  return <div className="space-y-3">
    <p className="font-medium">{p.name} · {data.month.slice(0,7)}</p>
    <div className="grid grid-cols-2 gap-3">
      {rows.map(([label,n,max,unit])=>{
        const rate=max ? n/max : 0;
        return <div className="rounded-panel border border-line p-3" key={label}>
          <div className="text-fine text-ink-2">{label}</div>
          <div className={rate>=0.9 || max===0?"text-danger":rate>=0.8?"text-warn":"text-ink"}>
            {(n/unit).toLocaleString()} / {max==null?"∞":(max/unit).toLocaleString()}
            {rate>=0.8 && " · "+Math.floor(rate*100)+"%"}
          </div>
        </div>;
      })}
    </div>
    <p className="text-small text-ink-2">{t("回收站已计入","Included trash")} {(s.trash_bytes/1048576).toLocaleString()} MiB · API {u.calls} · {t("失败","Failed")} {u.failed}</p>
    <p className="text-small">{t("模型调用","Model calls")} {u.model_calls} · {t("用量未知","Unknown")} {u.unknown_calls} · Tokens ↑ {u.input_tokens} ↓ {u.output_tokens}</p>
    <details><summary>{t("每日汇总","Daily totals")}</summary>
      <Table><THead><Tr><Th>{t("日期","Day")}</Th><Th>API</Th><Th>{t("检索","Search")}</Th><Th>Tokens ↑ / ↓</Th></Tr></THead>
      <TBody>{data.daily.map(d=><Tr key={d.day}><Td>{d.day}</Td><Td>{d.calls}</Td><Td>{d.searches}</Td><Td>{d.input_tokens} / {d.output_tokens}</Td></Tr>)}</TBody></Table>
    </details>
    {data.events && <details><summary>{t("最近 50 条调用","Last 50 events")}</summary>
      {data.events.map(e=><div key={e.id} className="border-t border-line py-2 text-fine break-all">{new Date(e.occurred_at).toLocaleString()} · {e.status} · {e.label} {e.kind==="model" && (e.usage_known ? e.input_tokens+" / "+e.output_tokens : "—")}</div>)}
    </details>}
  </div>;
}

export function TenantResources({id}:{id:string}) {
  const plans=usePlans();
  const [plan,setPlan]=useState<string>();
  const data=useQuery({queryKey:["resources",id],queryFn:()=>api.tenantResources(id)});
  const change=useMutation({mutationFn:(value:string)=>api.assignPlan(id,value||null),onSuccess:()=>{void data.refetch();}});
  const selected=plan??(data.data?.plan.manual?data.data.plan.code:"");
  return <div className="space-y-4">
    {data.data && <>
      <div className="flex items-center gap-2">
        <SearchSelect className="flex-1" value={selected||"-"} options={[{value:"-",label:t("跟随订阅","Follow subscription")},...(plans.data??[]).map(p=>({value:p.code,label:p.name}))]}
          onChange={v=>setPlan(v==="-"?"":v)} placeholder={t("选择套餐","Choose a plan")}/>
        <Button disabled={change.isPending || plan===undefined} onClick={()=>change.mutate(selected)}>{t("应用","Apply")}</Button>
        <LinkButton onClick={()=>void data.refetch()}>{t("刷新","Refresh")}</LinkButton>
      </div>
      <Usage data={data.data}/>
    </>}
    {(change.error || data.error) && <p role="alert">{(change.error||data.error)?.message}</p>}
  </div>;
}

import { useEffect, useMemo, useState } from 'react';
import { loadPosAuditLogs, type PosAuditLogRecord } from '../../lib/firebase/owner';
interface Props { restaurantId: string; }
const field='w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm';
function dateLabel(value:PosAuditLogRecord['createdAt']):string {
 try { const date=value && typeof value==='object' && 'toDate' in value && typeof value.toDate==='function' ? value.toDate() : value instanceof Date ? value : new Date(String(value??'')); return Number.isNaN(date.getTime())?'Time unavailable':new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(date); } catch { return 'Time unavailable'; }
}
export function AuditTrailPanel({restaurantId}:Props){
 const [rows,setRows]=useState<PosAuditLogRecord[]>([]);const [search,setSearch]=useState('');const [busy,setBusy]=useState(true);const [message,setMessage]=useState('');
 useEffect(()=>{let active=true;setBusy(true);loadPosAuditLogs(restaurantId).then(v=>{if(active)setRows(v)}).catch(e=>{if(active)setMessage(e instanceof Error?e.message:'Unable to load audit trail')}).finally(()=>{if(active)setBusy(false)});return()=>{active=false}},[restaurantId]);
 const filtered=useMemo(()=>{const q=search.trim().toLowerCase();return rows.filter(r=>!q||[r.action,r.entityType,r.entityId,r.actorUid,r.summary].some(v=>String(v??'').toLowerCase().includes(q)))},[rows,search]);
 return <section className="space-y-4"><div className="rounded-xl border bg-white p-4"><h2 className="font-semibold text-[#071D35]">POS Security & Financial Audit Trail</h2><p className="mt-1 text-xs text-slate-500">Read-only server-recorded activity for table sessions, order edits, bills, bill printing and payment events. Latest 100 entries.</p><input className={field+' mt-3'} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search action, bill, table, user or event"/></div>
 {message&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm">{message}</p>}
 <div className="rounded-xl border bg-white p-4"><div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Activity history</h3><span className="text-xs text-slate-500">{filtered.length} events</span></div>
 {busy?<p className="text-sm text-slate-500">Loading audit events…</p>:filtered.map((r,i)=><article key={r.id||i} className="border-b py-3 last:border-0"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{r.action.replaceAll('_',' ')}</b><time className="text-xs text-slate-500">{dateLabel(r.createdAt)}</time></div><p className="mt-1 text-sm">{r.summary}</p><p className="mt-1 break-all text-xs text-slate-500">{r.entityType} · {r.entityId} · Actor {r.actorUid}</p></article>)}
 {!busy&&!filtered.length&&<p className="py-4 text-sm text-slate-500">No matching audit events found.</p>}
 </div><p className="text-xs text-slate-500">Audit entries are written by the trusted Order API Worker and cannot be edited or deleted by the restaurant owner. Financial totals remain sourced from verified orders and bill records.</p></section>;
}

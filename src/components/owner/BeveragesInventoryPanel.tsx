import { useState, type FormEvent } from 'react';
import { adjustBeverageStock, receiveBeverageStock, saveOwnerBeverage } from '../../lib/firebase/owner';
import type { OwnerWorkspace } from '../../lib/firebase/owner';

interface Props { data: OwnerWorkspace; restaurantId: string; onRefresh: () => Promise<void>; }
const input = 'w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm';
const button = 'rounded-lg bg-[#071D35] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const money = (minor:number,currency:string) => new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);
export function BeveragesInventoryPanel({ data, restaurantId, onRefresh }: Props) {
  const [draft,setDraft] = useState<{id?:string;name:string;description:string;price:string;imageUrl:string;isPublished:boolean}>({name:'',description:'',price:'',imageUrl:'',isPublished:true});
  const [receive,setReceive] = useState<Record<string,{quantity:string;rate:string}>>({});
  const [adjust,setAdjust] = useState<Record<string,{direction:'increase'|'decrease';quantity:string;rate:string;reason:string}>>({});
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState(false);
  async function run(action:()=>Promise<void>, success:string): Promise<boolean> {
    setBusy(true);setMessage('');setError(false);
    try { await action(); await onRefresh(); setMessage(success); return true; }
    catch(e) { setError(true);setMessage(e instanceof Error?e.message:'Unable to save beverage inventory.'); return false; }
    finally { setBusy(false); }
  }
  async function submit(e:FormEvent) {
    e.preventDefault();
    const price=Number(draft.price);
    if(!draft.name.trim()||!Number.isFinite(price)||price<0){setError(true);setMessage('Enter a beverage name and valid selling price.');return;}
    const saved = await run(()=>saveOwnerBeverage(restaurantId,{...draft,price,currency:data.restaurant.currency,sortOrder:draft.id ? (data.beverages.find(b=>b.id===draft.id)?.sortOrder ?? data.beverages.length) : data.beverages.length}), draft.id ? 'Beverage details updated.' : 'Beverage added to Common Beverages.');
    if(saved) setDraft({name:'',description:'',price:'',imageUrl:'',isPublished:true});
  }
  return <section className="space-y-4">
    {message&&<div role="status" className={error?'rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800':'rounded-lg border border-[#B7E4D6] bg-[#EFFAF6] p-3 text-sm text-[#075E4F]'}>{message}</div>}
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
      <h2 className="font-semibold text-[#071D35]">{draft.id ? 'Edit beverage' : 'Add a beverage'}</h2>
      <p className="mt-1 text-xs text-[#617488]">Create the product first, then record each supplier delivery as a separate FIFO purchase batch.</p>
      <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
        <input required maxLength={120} className={input} placeholder="Beverage name (e.g. Mineral Water)" value={draft.name} onChange={e=>setDraft(v=>({...v,name:e.target.value}))}/>
        <input required type="number" min="0" step="0.01" className={input} placeholder="Selling rate (₹)" value={draft.price} onChange={e=>setDraft(v=>({...v,price:e.target.value}))}/>
        <input className={input} placeholder="Description (optional)" value={draft.description} onChange={e=>setDraft(v=>({...v,description:e.target.value}))}/>
        <input type="url" className={input} placeholder="Image URL (optional)" value={draft.imageUrl} onChange={e=>setDraft(v=>({...v,imageUrl:e.target.value}))}/>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.isPublished} onChange={e=>setDraft(v=>({...v,isPublished:e.target.checked}))}/>Show on customer menu</label>
        <button className={button} disabled={busy}>{draft.id ? 'Save beverage' : 'Add beverage'}</button>{draft.id&&<button type="button" className="rounded-lg border px-4 py-2 text-sm" onClick={()=>setDraft({name:'',description:'',price:'',imageUrl:'',isPublished:true})}>Cancel edit</button>}
      </form>
    </div>
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-[#071D35]">Common Beverages & Stock</h2><span className="text-xs text-[#617488]">{data.beverages.length} products</span></div>
      {data.beverages.length===0?<p className="text-sm text-[#617488]">No beverages added yet.</p>:<div className="space-y-4">
        {data.beverages.map(item=>{
          const batches=[...(item.batches||[])].sort((a,b)=>a.receivedAt.localeCompare(b.receivedAt));
          const draftReceive=receive[item.id]||{quantity:'',rate:''};
          const draftAdjust=adjust[item.id]||{direction:'decrease' as const,quantity:'',rate:'',reason:''};
          const sold=batches.reduce((sum,b)=>sum+b.receivedQuantity-b.remainingQuantity,0);
          return <article key={item.id} className="rounded-xl border border-[#E2E8F0] p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="font-semibold text-[#071D35]">{item.name}</h3><p className="text-xs text-[#617488]">Selling {money(item.priceMinor,item.currency)} · {item.isPublished?'Published':'Hidden'}</p></div>
              <div className="text-right"><p className="text-lg font-bold text-[#007E6B]">{item.stockAvailable} <span className="text-xs font-normal text-[#617488]">in stock</span></p><p className="text-xs text-[#617488]">{sold} sold / used</p><button type="button" className="mt-1 text-xs font-semibold text-[#007E6B] underline" onClick={()=>setDraft({id:item.id,name:item.name,description:item.description,price:String(item.priceMinor/100),imageUrl:item.imageUrl||'',isPublished:item.isPublished})}>Edit details</button></div>
            </div>
            <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={e=>{e.preventDefault();void run(()=>receiveBeverageStock(restaurantId,item.id,{quantity:Number(draftReceive.quantity),purchaseRate:Number(draftReceive.rate)}),'New purchase batch received and added to remaining stock.').then(saved=>{if(saved)setReceive(v=>({...v,[item.id]:{quantity:'',rate:''}}));});}}>
              <input required type="number" min="1" step="1" className={input} placeholder="Received quantity" value={draftReceive.quantity} onChange={e=>setReceive(v=>({...v,[item.id]:{...draftReceive,quantity:e.target.value}}))}/>
              <input required type="number" min="0" step="0.01" className={input} placeholder="Purchase rate per unit (₹)" value={draftReceive.rate} onChange={e=>setReceive(v=>({...v,[item.id]:{...draftReceive,rate:e.target.value}}))}/>
              <button className={button} disabled={busy}>Receive stock</button>
            </form>

            <form className="mt-3 rounded-lg border border-dashed border-[#B8C7D6] bg-[#F8FAFC] p-3" onSubmit={e=>{e.preventDefault();void run(()=>adjustBeverageStock(restaurantId,item.id,{direction:draftAdjust.direction,quantity:Number(draftAdjust.quantity),reason:draftAdjust.reason,purchaseRate:draftAdjust.direction==='increase'?Number(draftAdjust.rate):undefined}), 'Manual stock adjustment saved with FIFO history.').then(saved=>{if(saved)setAdjust(v=>({...v,[item.id]:{direction:'decrease',quantity:'',rate:'',reason:''}}));});}}>
              <h4 className="text-sm font-semibold text-[#071D35]">Manual stock adjustment</h4>
              <p className="mt-1 text-xs text-[#617488]">Use this for damaged, missing, found or corrected stock. Every change is recorded.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <select className={input} value={draftAdjust.direction} onChange={e=>setAdjust(v=>({...v,[item.id]:{...draftAdjust,direction:e.target.value as 'increase'|'decrease'}}))}><option value="decrease">Decrease stock</option><option value="increase">Increase stock</option></select>
                <input required type="number" min="1" step="1" className={input} placeholder="Quantity" value={draftAdjust.quantity} onChange={e=>setAdjust(v=>({...v,[item.id]:{...draftAdjust,quantity:e.target.value}}))}/>
                {draftAdjust.direction==='increase'&&<input required type="number" min="0" step="0.01" className={input} placeholder="Purchase rate per unit (₹)" value={draftAdjust.rate} onChange={e=>setAdjust(v=>({...v,[item.id]:{...draftAdjust,rate:e.target.value}}))}/>}
                <input required maxLength={240} className={input} placeholder="Reason (e.g. damaged 5 bottles)" value={draftAdjust.reason} onChange={e=>setAdjust(v=>({...v,[item.id]:{...draftAdjust,reason:e.target.value}}))}/>
              </div>
              <button className="mt-2 rounded-lg border border-[#007E6B] px-4 py-2 text-sm font-semibold text-[#007E6B]" disabled={busy}>Save stock adjustment</button>
            </form>
            {(item.stockAdjustments||[]).length>0&&<div className="mt-3"><h4 className="text-xs font-semibold text-[#071D35]">Recent manual adjustments</h4><div className="mt-1 space-y-1">{[...(item.stockAdjustments||[])].slice().reverse().map(a=><p key={a.adjustmentId} className="text-xs text-[#617488]">{new Date(a.adjustedAt).toLocaleString('en-IN')} · {a.direction==='increase'?'+':'−'}{a.quantity} · {a.reason}{a.purchaseRateMinor!==null?' · Cost '+money(a.purchaseRateMinor,item.currency):''}</p>)}</div></div>}
            <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-xs"><thead><tr className="border-b text-[#617488]"><th className="py-2">Received date</th><th>Received</th><th>Remaining</th><th>Purchase rate</th><th>Batch cost</th></tr></thead><tbody>
              {batches.map(batch=><tr key={batch.batchId} className="border-b last:border-0"><td className="py-2">{new Date(batch.receivedAt).toLocaleString('en-IN')}</td><td>{batch.receivedQuantity}</td><td>{batch.remainingQuantity}</td><td>{money(batch.unitCostMinor,item.currency)}</td><td>{money(batch.receivedQuantity*batch.unitCostMinor,item.currency)}</td></tr>)}
            </tbody></table></div>
            <p className="mt-2 text-[11px] text-[#617488]">FIFO: oldest stock is deducted first. Purchase batches retain their original unit cost.</p>
          </article>;
        })}
      </div>}
    </div>
  </section>;
}

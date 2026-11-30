import { useEffect, useMemo, useState } from 'react';
import { loadPackagedProducts, savePackagedProduct, type PackagedProductRecord } from '../../lib/firebase/owner';

interface Props { restaurantId: string; currency: string; }
const field = 'w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm';
const button = 'rounded-lg bg-[#071D35] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const money = (minor:number,currency:string) => new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);
const blank = { barcode:'', name:'', brand:'', purchaseRate:'', sellingPrice:'', stockQty:'0', minStock:'0' };

export function PackagedInventoryPanel({restaurantId,currency}:Props) {
 const [products,setProducts]=useState<PackagedProductRecord[]>([]);
 const [form,setForm]=useState(blank); const [scan,setScan]=useState(''); const [message,setMessage]=useState(''); const [busy,setBusy]=useState(false);
 async function refresh(){setProducts(await loadPackagedProducts(restaurantId));}
 useEffect(()=>{let alive=true;loadPackagedProducts(restaurantId).then(v=>{if(alive)setProducts(v)}).catch(e=>{if(alive)setMessage(e instanceof Error?e.message:'Unable to load inventory')});return()=>{alive=false}},[restaurantId]);
 const filtered=useMemo(()=>{const q=scan.trim().toLowerCase();return products.filter(p=>!q||p.barcode.toLowerCase().includes(q)||p.name.toLowerCase().includes(q)||p.brand.toLowerCase().includes(q))},[products,scan]);
 function handleScan(value:string){setScan(value);const exact=products.find(p=>p.barcode===value.trim());if(exact)setMessage('Barcode found: '+exact.name);}
 async function add(){setBusy(true);setMessage('');try{if(products.some(p=>p.barcode===form.barcode.trim()))throw new Error('This barcode is already registered.');const id='pkg_'+crypto.randomUUID().replace(/-/g,'');await savePackagedProduct(restaurantId,{id,barcode:form.barcode.trim(),name:form.name,brand:form.brand,purchaseRateMinor:Math.round(Number(form.purchaseRate)*100),sellingPriceMinor:Math.round(Number(form.sellingPrice)*100),stockQty:Number(form.stockQty),minStock:Number(form.minStock)});await refresh();setForm(blank);setMessage('Product registered successfully.')}catch(e){setMessage(e instanceof Error?e.message:'Unable to save product')}finally{setBusy(false)}}
 async function changeStock(p:PackagedProductRecord,delta:number){if(delta===0)return;const qty=p.stockQty+delta;if(qty<0){setMessage('Stock cannot go below zero.');return;}setBusy(true);try{await savePackagedProduct(restaurantId,{id:p.id,barcode:p.barcode,name:p.name,brand:p.brand,purchaseRateMinor:p.purchaseRateMinor,sellingPriceMinor:p.sellingPriceMinor,stockQty:qty,minStock:p.minStock});await refresh();setMessage('Stock updated for '+p.name)}catch(e){setMessage(e instanceof Error?e.message:'Stock update failed')}finally{setBusy(false)}}
 return <section className="space-y-4">
  <div className="rounded-xl border bg-white p-4"><h2 className="font-semibold text-[#071D35]">Packaged Products & Barcode Inventory</h2><p className="mt-1 text-xs text-slate-500">Register packaged goods, scan a barcode using a keyboard/Bluetooth HID scanner, and track purchase rate, selling rate and stock.</p>
   <label className="mt-3 block text-xs">Scan or search barcode / product<input className={field+' mt-1'} autoFocus value={scan} onChange={e=>handleScan(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){const found=products.find(p=>p.barcode===scan.trim());setMessage(found?'Barcode found: '+found.name:'Barcode not registered. Add it below.')}}} placeholder="Scan barcode or type product name"/></label>
  </div>
  <div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Register new product</h3><div className="mt-3 grid gap-2 sm:grid-cols-2">
   {([['Barcode','barcode'],['Product name','name'],['Brand','brand'],['Purchase rate (₹)','purchaseRate'],['Selling rate (₹)','sellingPrice'],['Opening stock','stockQty'],['Low-stock alert at','minStock']] as const).map(([label,key])=><label className="text-xs" key={key}>{label}<input className={field+' mt-1'} value={form[key]} type={['purchaseRate','sellingPrice','stockQty','minStock'].includes(key)?'number':'text'} min="0" onChange={e=>setForm(v=>({...v,[key]:e.target.value}))}/></label>)}
  </div><button className={button+' mt-3'} disabled={busy||!form.barcode.trim()||!form.name.trim()||form.purchaseRate===''||form.sellingPrice===''} onClick={()=>void add()}>Save product</button></div>
  {message&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm">{message}</p>}
  <div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Product stock</h3><p className="mt-1 text-xs text-slate-500">{filtered.length} product(s)</p>
   {filtered.map(p=><div key={p.id} className="border-b py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="text-sm">{p.name}</b><p className="text-xs text-slate-500">{p.brand||'No brand'} · Barcode: {p.barcode}</p><p className="text-xs">Buy {money(p.purchaseRateMinor,currency)} · Sell {money(p.sellingPriceMinor,currency)} · Margin {money(p.sellingPriceMinor-p.purchaseRateMinor,currency)}</p></div><span className={'rounded-full px-2 py-1 text-xs '+(p.stockQty<=p.minStock?'bg-amber-100 text-amber-900':'bg-slate-100')}>Stock {p.stockQty}</span></div><div className="mt-2 flex gap-2"><button className="rounded-lg border px-3 py-1 text-xs" disabled={busy} onClick={()=>void changeStock(p,1)}>+1 stock</button><button className="rounded-lg border px-3 py-1 text-xs" disabled={busy||p.stockQty===0} onClick={()=>void changeStock(p,-1)}>−1 stock</button></div></div>)}
   {!filtered.length&&<p className="py-4 text-sm text-slate-500">No matching products.</p>}
  </div>
  <p className="text-xs text-slate-500">Note: this module currently maintains its own stock register. Automatic stock deduction from QR orders and camera barcode scanning require the next integration/device-compatibility phase; keyboard-wedge USB/Bluetooth HID scanners can enter barcode values here.</p>
 </section>;
}

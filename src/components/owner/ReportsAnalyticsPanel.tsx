import { useMemo, useState } from 'react';
import type { MenuCategory, MenuItem, Order } from '../../lib/firebase/types';

type Period = 'daily' | 'weekly' | 'monthly' | 'custom' | 'all';
interface Props { orders: Order[]; categories: MenuCategory[]; menuItems: MenuItem[]; currency: string; }
interface ItemTotals { name: string; categoryId: string; ordered: number; cancelled: number; net: number; grossMinor: number; cancelledMinor: number; netMinor: number; }
const dateKey = (value: unknown) => {
  if (!value) return '';
  const date = typeof (value as {toDate?:()=>Date}).toDate === 'function'
    ? (value as {toDate:()=>Date}).toDate()
    : new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};
const todayKey = () => dateKey(new Date());
const money = (minor:number,currency:string) => new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);
const shiftDay = (key:string,days:number) => { const d=new Date(key+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); };

export function ReportsAnalyticsPanel({ orders, categories, menuItems, currency }: Props) {
  const [period,setPeriod] = useState<Period>('daily');
  const [from,setFrom] = useState(todayKey());
  const [to,setTo] = useState(todayKey());
  const categoryById = useMemo(()=>new Map(categories.map(c=>[c.id,c.name])),[categories]);
  const menuById = useMemo(()=>new Map(menuItems.map(i=>[i.id,i])),[menuItems]);
  const bounds = useMemo(()=>{
    const today=todayKey();
    if(period==='daily') return {from:today,to:today};
    if(period==='weekly') { const weekday=new Date(today+'T00:00:00Z').getUTCDay(); const monday=shiftDay(today,-((weekday+6)%7)); return {from:monday,to:today}; }
    if(period==='monthly') return {from:today.slice(0,7)+'-01',to:today};
    if(period==='custom') return {from,to};
    return {from:'0000-01-01',to:'9999-12-31'};
  },[period,from,to]);
  const filtered = useMemo(()=>orders.filter(o=>{const key=dateKey(o.createdAt);return key && key>=bounds.from && key<=bounds.to;}),[orders,bounds]);
  const report = useMemo(()=>{
    const rows=new Map<string,ItemTotals>();
    let orderCount=0,grossMinor=0,cancelledMinor=0,netMinor=0,orderedUnits=0,cancelledUnits=0;
    const reasons=new Map<string,{units:number;amountMinor:number}>();
    const byDay=new Map<string,{orders:number;netMinor:number}>();
    for(const order of filtered){
      orderCount++;
      const day=dateKey(order.createdAt); const daily=byDay.get(day)??{orders:0,netMinor:0}; daily.orders++; byDay.set(day,daily);
      const original=order.originalItems?.length?order.originalItems:order.items;
      const cancellations=order.itemCancellations??[];
      const cancelledById=new Map<string,{qty:number;amount:number}>();
      for(const cancellation of cancellations){const current=cancelledById.get(cancellation.menuItemId)??{qty:0,amount:0};current.qty+=cancellation.cancelledQuantity;current.amount+=cancellation.amountMinor;cancelledById.set(cancellation.menuItemId,current);const reason=String(cancellation.reason||'Not specified');const summary=reasons.get(reason)??{units:0,amountMinor:0};summary.units+=cancellation.cancelledQuantity;summary.amountMinor+=cancellation.amountMinor;reasons.set(reason,summary);}
      for(const line of original){
        const menu=menuById.get(line.menuItemId); const categoryId=line.categoryId??menu?.categoryId??'uncategorized';
        const cancellation=cancelledById.get(line.menuItemId)??{qty:0,amount:0};
        const wholeOrderCancelled=order.status==='cancelled'&&!cancellations.length;
        const cancelledQty=wholeOrderCancelled?line.quantity:Math.min(line.quantity,cancellation.qty);
        const activeLine=order.items.find(item=>item.menuItemId===line.menuItemId);
        const netQty=wholeOrderCancelled?0:(activeLine?.quantity??Math.max(0,line.quantity-cancelledQty));
        const gross=line.quantity*line.unitPriceMinor;
        const cancelled=wholeOrderCancelled?gross:(cancellation.amount||cancelledQty*line.unitPriceMinor);
        const net=netQty*line.unitPriceMinor;
        const key=line.menuItemId;
        const row=rows.get(key)??{name:line.name,categoryId,ordered:0,cancelled:0,net:0,grossMinor:0,cancelledMinor:0,netMinor:0};
        row.ordered+=line.quantity;row.cancelled+=cancelledQty;row.net+=netQty;row.grossMinor+=gross;row.cancelledMinor+=cancelled;row.netMinor+=net;
        rows.set(key,row);
        orderedUnits+=line.quantity;cancelledUnits+=cancelledQty;grossMinor+=gross;cancelledMinor+=cancelled;netMinor+=net;
        daily.netMinor+=net;byDay.set(day,daily);
      }
    }
    const grouped=new Map<string,ItemTotals[]>();
    for(const row of rows.values()){const list=grouped.get(row.categoryId)??[];list.push(row);grouped.set(row.categoryId,list);}
    for(const list of grouped.values())list.sort((a,b)=>b.netMinor-a.netMinor);
    return {orderCount,orderedUnits,cancelledUnits,grossMinor,cancelledMinor,netMinor,grouped,reasons:[...reasons.entries()].sort((a,b)=>b[1].amountMinor-a[1].amountMinor),averageOrderMinor:orderCount?Math.round(netMinor/orderCount):0,byDay:[...byDay.entries()].sort((a,b)=>a[0].localeCompare(b[0]))};
  },[filtered,menuById]);
  const periodLabel=period==='daily'?'Daily':period==='weekly'?'Weekly':period==='monthly'?'Monthly':period==='custom'?'Custom range':'All time';
  return <section className="space-y-4">
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-[#071D35]">Reports & Analytics</h2><p className="text-xs text-[#617488]">Category-wise and item-wise sales · India Standard Time</p></div><select className="rounded-lg border px-3 py-2 text-sm" value={period} onChange={e=>setPeriod(e.target.value as Period)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom date range</option><option value="all">All time</option></select></div>
      {period==='custom'&&<div className="mt-3 flex flex-wrap gap-3"><label className="text-xs">From<input type="date" className="mt-1 block rounded-lg border px-3 py-2 text-sm" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="text-xs">To<input type="date" min={from} className="mt-1 block rounded-lg border px-3 py-2 text-sm" value={to} onChange={e=>setTo(e.target.value)}/></label></div>}
      <p className="mt-3 text-xs text-[#617488]">{periodLabel} · {bounds.from} to {bounds.to}</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[['Orders',report.orderCount],['Ordered units',report.orderedUnits],['Cancelled units',report.cancelledUnits],['Net units',report.orderedUnits-report.cancelledUnits]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">{label}</p><p className="mt-1 text-2xl font-bold text-[#071D35]">{value}</p></div>)}
      {[['Gross ordered',report.grossMinor],['Cancelled amount',report.cancelledMinor],['Net sales',report.netMinor],['Average net order',report.averageOrderMinor]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">{label}</p><p className="mt-1 text-xl font-bold text-[#071D35]">{money(Number(value),currency)}</p></div>)}
    </div>
    {period!=='daily'&&period!=='all'&&<div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><h3 className="mb-2 font-semibold">Day-wise summary</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-[#617488]"><th className="py-2">Date</th><th>Orders</th><th>Net sales</th></tr></thead><tbody>{report.byDay.map(([day,value])=><tr key={day} className="border-b last:border-0"><td className="py-2">{day}</td><td>{value.orders}</td><td>{money(value.netMinor,currency)}</td></tr>)}</tbody></table></div></div>}
    {report.reasons.length>0&&<div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><h3 className="mb-2 font-semibold">Cancellation reasons</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-[#617488]"><th className="py-2">Reason</th><th>Units cancelled</th><th>Cancelled amount</th></tr></thead><tbody>{report.reasons.map(([reason,value])=><tr key={reason} className="border-b last:border-0"><td className="py-2">{reason}</td><td>{value.units}</td><td className="text-red-700">{money(value.amountMinor,currency)}</td></tr>)}</tbody></table></div></div>}
    <div className="space-y-3">{[...report.grouped.entries()].sort((a,b)=>(categoryById.get(a[0])??'Uncategorized').localeCompare(categoryById.get(b[0])??'Uncategorized')).map(([categoryId,rows])=><div key={categoryId} className="rounded-xl border border-[#E2E8F0] bg-white p-4"><div className="mb-3 flex flex-wrap justify-between gap-2"><h3 className="font-semibold text-[#071D35]">{categoryById.get(categoryId)??'Uncategorized'}</h3><p className="text-sm font-semibold">{money(rows.reduce((sum,row)=>sum+row.netMinor,0),currency)} net sales</p></div><div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b text-xs text-[#617488]"><th className="py-2">Item</th><th>Ordered</th><th>Cancelled</th><th>Net sold</th><th>Gross</th><th>Cancelled amount</th><th>Net sales</th></tr></thead><tbody>{rows.map(row=><tr key={row.name} className="border-b last:border-0"><td className="py-2 font-medium">{row.name}</td><td>{row.ordered}</td><td className="text-red-700">{row.cancelled}</td><td>{row.net}</td><td>{money(row.grossMinor,currency)}</td><td className="text-red-700">{money(row.cancelledMinor,currency)}</td><td className="font-semibold">{money(row.netMinor,currency)}</td></tr>)}</tbody></table></div></div>)}</div>
    {report.grouped.size===0&&<div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center text-sm text-[#617488]">No orders found for this reporting period.</div>}
  </section>;
}

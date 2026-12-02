import { useMemo, useState } from 'react';
import type { MenuCategory, MenuItem, Order } from '../../lib/firebase/types';

type Period = 'today' | 'yesterday' | 'week' | 'month' | 'custom' | 'all';
type CancellationFilter = 'all' | 'with' | 'without';
interface Props { orders: Order[]; categories: MenuCategory[]; menuItems: MenuItem[]; currency: string; timezone?: string; }
interface ItemTotals {
  id: string; name: string; categoryId: string; ordered: number; cancelled: number; net: number;
  grossMinor: number; cancelledMinor: number; netMinor: number; purchaseCostMinor: number; grossProfitMinor: number; costKnownUnits: number; costUnknownUnits: number;
  orderIds: Set<string>;
  reasons: Map<string, { units: number; amountMinor: number }>;
  days: Map<string, { orderIds: Set<string>; netMinor: number }>;
}
const dateKey = (value: unknown, timezone: string) => {
  if (!value) return '';
  const date = typeof (value as {toDate?:()=>Date}).toDate === 'function'
    ? (value as {toDate:()=>Date}).toDate()
    : new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};
const todayKey = (timezone: string) => dateKey(new Date(), timezone);
const money = (minor:number,currency:string) => new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);
const shiftDay = (key:string,days:number) => { const d=new Date(key+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); };
const fieldClass = 'min-h-[42px] rounded-lg border border-[#D7E0E8] bg-white px-3 py-2 text-sm text-[#071D35]';

export function ReportsAnalyticsPanel({ orders, categories, menuItems, currency, timezone = 'Asia/Kolkata' }: Props) {
  const [period,setPeriod] = useState<Period>('today');
  const [from,setFrom] = useState(todayKey(timezone));
  const [to,setTo] = useState(todayKey(timezone));
  const [categoryId,setCategoryId] = useState('all');
  const [itemId,setItemId] = useState('all');
  const [minQty,setMinQty] = useState('');
  const [maxQty,setMaxQty] = useState('');
  const [cancellation,setCancellation] = useState<CancellationFilter>('all');
  const categoryById = useMemo(()=>new Map(categories.map(c=>[c.id,c.name])),[categories]);
  const menuById = useMemo(()=>new Map(menuItems.map(i=>[i.id,i])),[menuItems]);
  const bounds = useMemo(()=>{
    const today=todayKey(timezone);
    if(period==='today') return {from:today,to:today};
    if(period==='yesterday') { const yesterday=shiftDay(today,-1); return {from:yesterday,to:yesterday}; }
    if(period==='week') { const weekday=new Date(today+'T00:00:00Z').getUTCDay(); return {from:shiftDay(today,-((weekday+6)%7)),to:today}; }
    if(period==='month') return {from:today.slice(0,7)+'-01',to:today};
    if(period==='custom') return {from,to};
    return {from:'0000-01-01',to:'9999-12-31'};
  },[period,from,to,timezone]);
  const dateFilteredOrders = useMemo(()=>orders.filter(o=>{const key=dateKey(o.createdAt,timezone);return key && key>=bounds.from && key<=bounds.to;}),[orders,bounds,timezone]);
  const categoryItems = useMemo(()=>categoryId==='all'?menuItems:menuItems.filter(item=>item.categoryId===categoryId),[categoryId,menuItems]);
  const report = useMemo(()=>{
    const rows=new Map<string,ItemTotals>();
    for(const order of dateFilteredOrders){
      const day=dateKey(order.createdAt,timezone);
      const original=order.originalItems?.length?order.originalItems:order.items;
      const cancellations=order.itemCancellations??[];
      const cancelledById=new Map<string,{qty:number;amount:number;reasons:Array<{reason:string;qty:number;amount:number}>}>();
      for(const entry of cancellations){
        const current=cancelledById.get(entry.menuItemId)??{qty:0,amount:0,reasons:[]};
        current.qty+=entry.cancelledQuantity;
        current.amount+=Number.isFinite(entry.amountMinor)?entry.amountMinor:entry.cancelledQuantity*entry.unitPriceMinor;
        current.reasons.push({reason:String(entry.reason||'Not specified'),qty:entry.cancelledQuantity,amount:Number.isFinite(entry.amountMinor)?entry.amountMinor:entry.cancelledQuantity*entry.unitPriceMinor});
        cancelledById.set(entry.menuItemId,current);
      }
      const originalById=new Map<string,typeof original[number]>();
      for(const line of original){
        const current=originalById.get(line.menuItemId);
        if(current) current.quantity+=line.quantity;
        else originalById.set(line.menuItemId,{...line});
      }
      const activeById=new Map<string,number>();
      for(const line of order.items) activeById.set(line.menuItemId,(activeById.get(line.menuItemId)??0)+line.quantity);
      for(const line of originalById.values()){
        const menu=menuById.get(line.menuItemId);
        const resolvedCategoryId=line.categoryId??menu?.categoryId??'uncategorized';
        const cancellationData=cancelledById.get(line.menuItemId)??{qty:0,amount:0,reasons:[]};
        const wholeOrderCancelled=order.status==='cancelled'&&!cancellations.length;
        const cancelledQty=wholeOrderCancelled?line.quantity:Math.min(line.quantity,cancellationData.qty);
        const netQty=wholeOrderCancelled?0:(activeById.has(line.menuItemId)?activeById.get(line.menuItemId)!:Math.max(0,line.quantity-cancelledQty));
        const gross=line.quantity*line.unitPriceMinor;
        const cancelledAmount=wholeOrderCancelled?gross:Math.min(gross,cancellationData.amount||cancelledQty*line.unitPriceMinor);
        const netAmount=Math.max(0,gross-cancelledAmount);
        const allocations = Array.isArray(line.costAllocations) ? line.costAllocations : [];
        const packagedAllocations = Array.isArray(line.packagedCostAllocations) ? line.packagedCostAllocations : [];
        const hasCost = packagedAllocations.length > 0 || typeof line.costTotalMinor === 'number' || (typeof line.unitCostMinor === 'number' && Number.isInteger(line.unitCostMinor) && line.unitCostMinor >= 0);
        let lineCost = hasCost ? (typeof line.costTotalMinor === 'number' ? line.costTotalMinor : Number(line.unitCostMinor) * line.quantity) : 0;
        if (packagedAllocations.length && line.quantity > 0) {
          // Packaged allocations are stored in FIFO order. When a line is
          // reduced or partially cancelled, retain the cost of the first
          // netQty units rather than averaging all original batches.
          let unitsLeft = netQty;
          lineCost = 0;
          for (const allocation of packagedAllocations) {
            const used = Math.min(unitsLeft, Number(allocation.quantity) || 0);
            lineCost += used * (Number(allocation.unitCostMinor) || 0);
            unitsLeft -= used;
            if (unitsLeft <= 0) break;
          }
        } else if (allocations.length && hasCost) {
          let unitsLeft = netQty;
          lineCost = 0;
          for (const allocation of allocations) {
            const used = Math.min(unitsLeft, Number(allocation.quantity) || 0);
            lineCost += used * (Number(allocation.unitCostMinor) || 0);
            unitsLeft -= used;
            if (unitsLeft <= 0) break;
          }
        } else if (hasCost && line.quantity > 0) {
          lineCost = Math.round(lineCost * netQty / line.quantity);
        }
        const row=rows.get(line.menuItemId)??{
          id:line.menuItemId,name:line.name,categoryId:resolvedCategoryId,ordered:0,cancelled:0,net:0,
          grossMinor:0,cancelledMinor:0,netMinor:0,purchaseCostMinor:0,grossProfitMinor:0,costKnownUnits:0,costUnknownUnits:0,orderIds:new Set<string>(),
          reasons:new Map<string,{units:number;amountMinor:number}>(),
          days:new Map<string,{orderIds:Set<string>;netMinor:number}>(),
        };
        row.ordered+=line.quantity;row.cancelled+=cancelledQty;row.net+=netQty;
        row.grossMinor+=gross;row.cancelledMinor+=cancelledAmount;row.netMinor+=netAmount;
        row.purchaseCostMinor+=lineCost;row.grossProfitMinor+=hasCost?netAmount-lineCost:0;
        if(hasCost) row.costKnownUnits+=netQty; else row.costUnknownUnits+=netQty;
        row.orderIds.add(order.id);
        const daily=row.days.get(day)??{orderIds:new Set<string>(),netMinor:0};
        daily.orderIds.add(order.id);daily.netMinor+=netAmount;row.days.set(day,daily);
        for(const reasonEntry of cancellationData.reasons){
          const reason=row.reasons.get(reasonEntry.reason)??{units:0,amountMinor:0};
          reason.units+=reasonEntry.qty;reason.amountMinor+=reasonEntry.amount;row.reasons.set(reasonEntry.reason,reason);
        }
        if(wholeOrderCancelled&&!cancellationData.reasons.length){
          const reason=row.reasons.get('Order cancelled')??{units:0,amountMinor:0};
          reason.units+=line.quantity;reason.amountMinor+=gross;row.reasons.set('Order cancelled',reason);
        }
        rows.set(line.menuItemId,row);
      }
    }
    const visibleRows=[...rows.values()].filter(row=>{
      if(categoryId!=='all'&&row.categoryId!==categoryId) return false;
      if(itemId!=='all'&&row.id!==itemId) return false;
      if(cancellation==='with'&&row.cancelled===0) return false;
      if(cancellation==='without'&&row.cancelled>0) return false;
      if(minQty!==''&&row.net<Number(minQty)) return false;
      if(maxQty!==''&&row.net>Number(maxQty)) return false;
      return true;
    }).sort((a,b)=>b.netMinor-a.netMinor);
    const grouped=new Map<string,ItemTotals[]>();
    const orderIds=new Set<string>();
    const reasons=new Map<string,{units:number;amountMinor:number}>();
    const days=new Map<string,{orderIds:Set<string>;netMinor:number}>();
    let orderedUnits=0,cancelledUnits=0,grossMinor=0,cancelledMinor=0,netMinor=0,purchaseCostMinor=0,grossProfitMinor=0,costKnownUnits=0,costUnknownUnits=0;
    for(const row of visibleRows){
      const group=grouped.get(row.categoryId)??[];group.push(row);grouped.set(row.categoryId,group);
      row.orderIds.forEach(id=>orderIds.add(id));
      orderedUnits+=row.ordered;cancelledUnits+=row.cancelled;grossMinor+=row.grossMinor;cancelledMinor+=row.cancelledMinor;netMinor+=row.netMinor;
      purchaseCostMinor+=row.purchaseCostMinor;grossProfitMinor+=row.grossProfitMinor;costKnownUnits+=row.costKnownUnits;costUnknownUnits+=row.costUnknownUnits;
      for(const [reason,value] of row.reasons){const current=reasons.get(reason)??{units:0,amountMinor:0};current.units+=value.units;current.amountMinor+=value.amountMinor;reasons.set(reason,current);}
      for(const [day,value] of row.days){const current=days.get(day)??{orderIds:new Set<string>(),netMinor:0};value.orderIds.forEach(id=>current.orderIds.add(id));current.netMinor+=value.netMinor;days.set(day,current);}
    }
    return {
      rows:visibleRows,grouped,orderCount:orderIds.size,orderedUnits,cancelledUnits,netUnits:orderedUnits-cancelledUnits,
      grossMinor,cancelledMinor,netMinor,purchaseCostMinor,grossProfitMinor,costKnownUnits,costUnknownUnits,averageOrderMinor:orderIds.size?Math.round(netMinor/orderIds.size):0,
      reasons:[...reasons.entries()].sort((a,b)=>b[1].amountMinor-a[1].amountMinor),
      byDay:[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([day,value])=>({day,orders:value.orderIds.size,netMinor:value.netMinor})),
    };
  },[dateFilteredOrders,menuById,categoryId,itemId,cancellation,minQty,maxQty]);
  const clearFilters=()=>{
    setPeriod('today');setFrom(todayKey(timezone));setTo(todayKey(timezone));setCategoryId('all');setItemId('all');
    setMinQty('');setMaxQty('');setCancellation('all');
  };
  const periodLabel=period==='today'?'Today':period==='yesterday'?'Yesterday':period==='week'?'This week':period==='month'?'This month':period==='custom'?'Custom date range':'All time';
  return <section className="space-y-4">
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold text-[#071D35]">Reports & Analytics</h2><p className="text-xs text-[#617488]">Live order data · Category-wise and item-wise performance · {timezone}</p></div>
        <button type="button" onClick={clearFilters} className="min-h-[40px] rounded-lg border border-[#D7E0E8] px-3 py-2 text-xs font-semibold text-[#3D5268] hover:bg-[#F7F9FB]">Clear All Filters</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-xs font-medium text-[#3D5268]">Date range
          <select className={fieldClass+' block w-full'} value={period} onChange={e=>setPeriod(e.target.value as Period)}>
            <option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">This Week</option><option value="month">This Month</option><option value="custom">Custom date range</option><option value="all">All time</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-[#3D5268]">Category
          <select className={fieldClass+' block w-full'} value={categoryId} onChange={e=>{setCategoryId(e.target.value);setItemId('all');}}>
            <option value="all">All Categories</option>
            {categories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-[#3D5268]">Item
          <select className={fieldClass+' block w-full'} value={itemId} onChange={e=>setItemId(e.target.value)}>
            <option value="all">All Items</option>
            {categoryItems.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {period==='custom'&&<div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-1">
          <label className="space-y-1 text-xs font-medium text-[#3D5268]">From<input type="date" className={fieldClass+' block w-full'} value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label className="space-y-1 text-xs font-medium text-[#3D5268]">To<input type="date" min={from} className={fieldClass+' block w-full'} value={to} onChange={e=>setTo(e.target.value)}/></label>
        </div>}
        <label className="space-y-1 text-xs font-medium text-[#3D5268]">Cancellation
          <select className={fieldClass+' block w-full'} value={cancellation} onChange={e=>setCancellation(e.target.value as CancellationFilter)}>
            <option value="all">All Items</option><option value="with">Cancelled Items Only</option><option value="without">Items Without Cancellation</option>
          </select>
        </label>
        <div className="space-y-1 text-xs font-medium text-[#3D5268]">
          <span>Net sold quantity</span>
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="Minimum net sold quantity" type="number" min="0" className={fieldClass+' w-full'} placeholder="Min qty" value={minQty} onChange={e=>setMinQty(e.target.value)}/>
            <input aria-label="Maximum net sold quantity" type="number" min="0" className={fieldClass+' w-full'} placeholder="Max qty" value={maxQty} onChange={e=>setMaxQty(e.target.value)}/>
          </div>
        </div>
      </div>
      <p className="text-xs text-[#617488]">{periodLabel} · {bounds.from} to {bounds.to} · {report.rows.length} item rows match the selected filters.</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[['Orders',report.orderCount],['Ordered quantity',report.orderedUnits],['Cancelled quantity',report.cancelledUnits],['Net sold quantity',report.netUnits]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">{label}</p><p className="mt-1 text-2xl font-bold text-[#071D35]">{value}</p></div>)}
      {[['Gross sales',report.grossMinor],['Cancelled amount',report.cancelledMinor],['Total Sales (Net)',report.netMinor],['Average net order',report.averageOrderMinor]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">{label}</p><p className="mt-1 text-xl font-bold text-[#071D35]">{money(Number(value),currency)}</p></div>)}
    </div>
    {report.byDay.length>1&&<div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><h3 className="mb-2 font-semibold">Day-wise summary</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-[#617488]"><th className="py-2">Date</th><th>Orders</th><th>Total Sales</th></tr></thead><tbody>{report.byDay.map(day=><tr key={day.day} className="border-b last:border-0"><td className="py-2">{day.day}</td><td>{day.orders}</td><td>{money(day.netMinor,currency)}</td></tr>)}</tbody></table></div></div>}
    {report.reasons.length>0&&<div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><h3 className="mb-2 font-semibold">Cancellation reasons</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-[#617488]"><th className="py-2">Reason</th><th>Units cancelled</th><th>Cancelled amount</th></tr></thead><tbody>{report.reasons.map(([reason,value])=><tr key={reason} className="border-b last:border-0"><td className="py-2">{reason}</td><td>{value.units}</td><td className="text-red-700">{money(value.amountMinor,currency)}</td></tr>)}</tbody></table></div></div>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">Tracked purchase cost (known-cost units)</p><p className="mt-1 text-xl font-bold text-[#071D35]">{money(report.purchaseCostMinor,currency)}</p></div><div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">Gross profit (before overheads)</p><p className={'mt-1 text-xl font-bold '+(report.grossProfitMinor<0?'text-red-700':'text-[#075E4F]')}>{report.costUnknownUnits>0?'Partial · '+money(report.grossProfitMinor,currency):money(report.grossProfitMinor,currency)}</p></div><div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#617488]">Cost data coverage</p><p className="mt-1 text-sm font-semibold">{report.costKnownUnits} units tracked · {report.costUnknownUnits} units missing cost</p></div></div>
    <div className="space-y-3">
      {[...report.grouped.entries()].sort((a,b)=>(categoryById.get(a[0])??'Uncategorized').localeCompare(categoryById.get(b[0])??'Uncategorized')).map(([id,rows])=>{
        const gross=rows.reduce((sum,row)=>sum+row.grossMinor,0);
        const cancelled=rows.reduce((sum,row)=>sum+row.cancelledMinor,0);
        const net=rows.reduce((sum,row)=>sum+row.netMinor,0);
        return <div key={id} className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <div className="mb-3 flex flex-wrap justify-between gap-2"><h3 className="font-semibold text-[#071D35]">{categoryById.get(id)??'Uncategorized'}</h3><p className="text-sm font-semibold">{money(net,currency)} Total Sales</p></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead><tr className="border-b text-xs text-[#617488]"><th className="py-2">Item</th><th>Ordered</th><th>Cancelled</th><th>Net sold</th><th>Gross</th><th>Cancelled amount</th><th>Total Sales</th><th>Purchase cost</th><th>Gross profit</th></tr></thead><tbody>
            {rows.map(row=><tr key={row.id} className="border-b last:border-0"><td className="py-2 font-medium">{row.name}</td><td>{row.ordered}</td><td className="text-red-700">{row.cancelled}</td><td>{row.net}</td><td>{money(row.grossMinor,currency)}</td><td className="text-red-700">{money(row.cancelledMinor,currency)}</td><td className="font-semibold">{money(row.netMinor,currency)}</td><td>{row.costUnknownUnits?'Partial · ':''}{money(row.purchaseCostMinor,currency)}</td><td className={row.costUnknownUnits?'text-[#617488]':row.grossProfitMinor<0?'text-red-700':'font-semibold'}>{row.costUnknownUnits?'—':money(row.grossProfitMinor,currency)}</td></tr>)}
            <tr className="border-t-2 font-semibold"><td className="py-2">Category total</td><td>{rows.reduce((s,r)=>s+r.ordered,0)}</td><td className="text-red-700">{rows.reduce((s,r)=>s+r.cancelled,0)}</td><td>{rows.reduce((s,r)=>s+r.net,0)}</td><td>{money(gross,currency)}</td><td className="text-red-700">{money(cancelled,currency)}</td><td>{money(net,currency)}</td><td>{money(rows.reduce((s,r)=>s+r.purchaseCostMinor,0),currency)}</td><td>{rows.some(r=>r.costUnknownUnits)?'Partial':'—'}</td></tr>
          </tbody></table></div>
        </div>;
      })}
    </div>
    {report.rows.length===0&&<div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center text-sm text-[#617488]">No orders or items match the selected filters.</div>}
  </section>;
}

import { useEffect, useMemo, useState } from 'react';
import { loadDailySnackRecord, saveDailySnackRecord } from '../../lib/firebase/owner';
import type { MenuItem, Order } from '../../lib/firebase/types';

interface SnackEntry {
  menuItemId: string;
  opening: number;
  produced: number;
  returned: number;
  wastage: number;
}
interface Props { restaurantId: string; menuItems: MenuItem[]; orders: Order[]; timezone: string; }
const field = 'w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm';
const btn = 'rounded-lg bg-[#071D35] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const money = (minor:number,currency:string) => new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);

export function DailySnacksPanel({restaurantId,menuItems,orders,timezone}:Props) {
  const [day,setDay] = useState(new Intl.DateTimeFormat('en-CA',{timeZone:timezone}).format(new Date()));
  const [entries,setEntries] = useState<SnackEntry[]>([]);
  const [item,setItem] = useState('');
  const [opening,setOpening] = useState('');
  const [produced,setProduced] = useState('');
  const [returned,setReturned] = useState('');
  const [wastage,setWastage] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setBusy(true);
    loadDailySnackRecord(restaurantId,day)
      .then(value => {
        if (!active) return;
        const stored = Array.isArray(value?.entries) ? value.entries as Array<Partial<SnackEntry>> : [];
        setEntries(stored.map(entry => ({
          menuItemId: String(entry.menuItemId ?? ''),
          opening: Number(entry.opening ?? 0),
          produced: Number(entry.produced ?? 0),
          returned: Number(entry.returned ?? 0),
          wastage: Number(entry.wastage ?? 0),
        })));
      })
      .catch(error => { if (active) setMessage(error instanceof Error ? error.message : 'Unable to load record'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  },[restaurantId,day]);

  const dayOrders = useMemo(() => orders.filter(order =>
    order.status !== 'cancelled'
    && new Intl.DateTimeFormat('en-CA',{timeZone:timezone}).format(order.createdAt.toDate()) === day
  ),[orders,timezone,day]);

  const sold = (id:string) => dayOrders.reduce((sum,order) =>
    sum + order.items.filter(line => line.menuItemId === id).reduce((n,line) => n + line.quantity,0),0);

  const salesMinor = (id:string) => dayOrders.reduce((sum,order) =>
    sum + order.items.filter(line => line.menuItemId === id).reduce((n,line) => n + line.unitPriceMinor * line.quantity,0),0);

  function add() {
    const values = [opening,produced,returned,wastage].map(Number);
    if (!item || values.some(value => !Number.isInteger(value) || value < 0) || entries.some(entry => entry.menuItemId === item)) {
      setMessage('Select a unique menu item and enter valid non-negative quantities.');
      return;
    }
    setEntries(current => [...current,{menuItemId:item,opening:values[0],produced:values[1],returned:values[2],wastage:values[3]}]);
    setItem('');setOpening('');setProduced('');setReturned('');setWastage('');setMessage('');
  }

  async function save() {
    for (const entry of entries) {
      const available = entry.opening + entry.produced;
      const soldQty = sold(entry.menuItemId);
      const expectedReturn = available - soldQty - entry.wastage;
      const name = menuItems.find(menuItem => menuItem.id === entry.menuItemId)?.name ?? 'An item';
      if (expectedReturn < 0) {
        setMessage(name + ': sold and wastage quantities exceed available quantity.');
        return;
      }
      if (entry.returned !== expectedReturn) {
        setMessage(name + ': closing return must equal the unsold quantity after wastage (' + expectedReturn + ').');
        return;
      }
    }
    setBusy(true);
    setMessage('');
    try {
      await saveDailySnackRecord(restaurantId,day,{entries});
      setMessage('Daily snack report saved. Closing returns are recorded only; no stock is carried into the next day.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to save daily record');
    } finally { setBusy(false); }
  }

  const totalSalesMinor = entries.reduce((sum,entry) => sum + salesMinor(entry.menuItemId),0);
  const currency = menuItems[0]?.currency ?? 'INR';

  return <section className="space-y-4">
    <div className="rounded-xl border bg-white p-4">
      <h2 className="font-semibold">Daily Snacks Production & Returns</h2>
      <p className="mt-1 text-xs text-slate-500">Record each day's opening and fresh production. Unsold quantity is recorded as closing return and is never carried into the next day's stock.</p>
      <label className="mt-3 block text-xs">Business date<input className={field+' mt-1'} type="date" value={day} onChange={event=>setDay(event.target.value)}/></label>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <select className={field} value={item} onChange={event=>setItem(event.target.value)}>
          <option value="">Select linked menu item</option>
          {menuItems.map(menuItem=><option key={menuItem.id} value={menuItem.id}>{menuItem.name}</option>)}
        </select>
        {([
          ['Opening qty',opening,setOpening],
          ['Fresh received / produced qty',produced,setProduced],
          ['Closing return qty',returned,setReturned],
          ['Wastage qty',wastage,setWastage],
        ] as const).map(([label,value,setter])=><label className="text-xs" key={label}>{label}
          <input className={field+' mt-1'} type="number" min="0" step="1" value={value} onChange={event=>setter(event.target.value)}/>
        </label>)}
      </div>
      <button className={btn+' mt-3'} disabled={busy} onClick={add}>Add daily item</button>
    </div>
    {message&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm">{message}</p>}
    <div className="rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Daily item summary</h3><span className="text-sm font-semibold">{money(totalSalesMinor,currency)} sales</span></div>
      {busy?<p className="py-3 text-sm text-slate-500">Loading…</p>:entries.map(entry=>{
        const menuItem = menuItems.find(candidate=>candidate.id===entry.menuItemId);
        const name = menuItem?.name ?? 'Deleted menu item';
        const soldQty = sold(entry.menuItemId);
        const amount = salesMinor(entry.menuItemId);
        const expectedReturn = entry.opening + entry.produced - soldQty - entry.wastage;
        return <div key={entry.menuItemId} className="border-b py-3 text-sm">
          <b>{name}</b>
          <p className="mt-1">Opening {entry.opening} · Fresh received/produced {entry.produced} · Sold {soldQty} · Closing return {entry.returned} · Wastage {entry.wastage}</p>
          <p className="mt-1">Expected return {expectedReturn} · Sales {money(amount,menuItem?.currency??currency)}</p>
          <button className="mt-1 text-xs text-red-700 underline" disabled={busy} onClick={()=>setEntries(current=>current.filter(candidate=>candidate.menuItemId!==entry.menuItemId))}>Remove</button>
        </div>;
      })}
      {!entries.length&&!busy&&<p className="py-3 text-sm text-slate-500">Add snack menu items to record today's production.</p>}
      <button className={btn+' mt-3'} disabled={busy||!entries.length} onClick={()=>void save()}>Save daily record</button>
    </div>
  </section>;
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { callOwnerPosApi, loadOwnerPosWorkspace, type OwnerPosWorkspace } from '../../lib/firebase/owner';
import type { RestaurantProfile } from '../../lib/firebase/types';

const panel = 'rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm';
const button = 'min-h-[42px] rounded-lg bg-[#071D35] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const money = (minor: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format((Number(minor) || 0) / 100);
const dateLabel = (value: unknown) => {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value instanceof Date ? value : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('en-IN') : '—';
};

type PosBill = OwnerPosWorkspace['bills'][number];

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function printableBill(bill: PosBill, restaurant: RestaurantProfile) {
  const rows = (bill.lineItems ?? []).map(line => `<tr><td>${escapeHtml(line.name)}</td><td>${Number(line.quantity ?? 0)}</td><td>${money(Number(line.unitPriceMinor ?? 0), bill.currency)}</td><td>${money(Number(line.amountMinor ?? Number(line.unitPriceMinor ?? 0) * Number(line.quantity ?? 0)), bill.currency)}</td></tr>`).join('');
  const logo = restaurant.logoUrl ? `<img class="restaurant-logo" src="${escapeHtml(restaurant.logoUrl)}" alt="${escapeHtml(restaurant.name)} logo">` : '';
  const gstBlock = restaurant.gstin ? `<div>GSTIN: ${escapeHtml(restaurant.gstin)}</div>` : '';
  const legalName = restaurant.legalBusinessName ? `<div>${escapeHtml(restaurant.legalBusinessName)}</div>` : '';
  const address = restaurant.gstAddress || restaurant.address;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(bill.billNumber)}</title><style>
    @page{size:80mm auto;margin:3mm}*{box-sizing:border-box}body{font:11px/1.35 Arial,sans-serif;color:#000;width:74mm;max-width:74mm;margin:0 auto;padding:2mm 0}
    .restaurant-logo{display:block;max-width:34mm;max-height:18mm;object-fit:contain;margin:0 auto 2mm;filter:grayscale(1)}h1{text-align:center;font-size:17px;margin:0 0 2mm;font-weight:700}
    .center{text-align:center}.muted{font-size:10px}.rule{border-top:1px dashed #000;margin:2mm 0}.meta{font-size:10px;margin:1mm 0}
    table{width:100%;border-collapse:collapse;margin-top:2mm;font-size:10px}th,td{padding:1.5mm 0;border-bottom:1px dotted #777;text-align:left;vertical-align:top}th:nth-child(2),td:nth-child(2){text-align:center;width:9mm}th:nth-child(3),td:nth-child(3){text-align:right;width:15mm}th:last-child,td:last-child{text-align:right;width:17mm}
    .totals{font-size:10px;margin-top:2mm}.total{font-size:15px;font-weight:bold;text-align:right;margin-top:2mm}.footer{text-align:center;margin-top:5mm;font-size:9px}.aurevo-logo{display:block;width:17mm;height:auto;max-height:8mm;object-fit:contain;filter:grayscale(1);margin:2mm auto 0}
    </style></head><body>
    ${logo}<h1>${escapeHtml(restaurant.name)}</h1>
    <div class="center muted">${legalName}${address ? `<div>${escapeHtml(address)}</div>` : ''}${restaurant.phone ? `<div>Ph: ${escapeHtml(restaurant.phone)}</div>` : ''}${gstBlock}</div>
    <div class="rule"></div><div class="center"><b>TAX INVOICE / FINAL BILL</b></div>
    <div class="meta">Bill: ${escapeHtml(bill.billNumber)}</div><div class="meta">Table: ${escapeHtml(bill.tableNumber)} · Date: ${escapeHtml(dateLabel(bill.createdAt))}</div>
    <div class="rule"></div><table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rule"></div><div class="totals">Subtotal: <span style="float:right">${money(Number(bill.subtotalMinor ?? 0), bill.currency)}</span><br>Discount: <span style="float:right">${money(Number(bill.discountMinor ?? 0), bill.currency)}</span><br>Service charge: <span style="float:right">${money(Number(bill.serviceChargeMinor ?? 0), bill.currency)}</span><br>Tax: <span style="float:right">${money(Number(bill.taxMinor ?? 0), bill.currency)}</span><br>Round off: <span style="float:right">${money(Number(bill.roundOffMinor ?? 0), bill.currency)}</span></div>
    <div class="total">TOTAL: ${money(bill.totalMinor, bill.currency)}</div>
    <div class="footer">Thank you. Visit again!<img class="aurevo-logo" src="/icon.svg" alt="AUREVO"></div>
    <script>window.onload=()=>window.print()<\\/script></body></html>`;
  const popup = window.open('', '_blank', 'width=420,height=760');
  if (!popup) throw new Error('Allow pop-ups for AUREVO to print the bill.');
  popup.document.open(); popup.document.write(html); popup.document.close();
}

export function SmartPosPanel({ restaurantId, restaurant }: { restaurantId: string; restaurant: RestaurantProfile }) {
  const [workspace, setWorkspace] = useState<OwnerPosWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [discountType, setDiscountType] = useState<'none' | 'flat' | 'percent'>('none');
  const [discountValue, setDiscountValue] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [billToPrint, setBillToPrint] = useState<PosBill | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { setWorkspace(await loadOwnerPosWorkspace(restaurantId)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load Smart POS workspace.'); }
    finally { setLoading(false); }
  }, [restaurantId]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { const timer = window.setInterval(() => { void refresh(); }, 10000); return () => window.clearInterval(timer); }, [refresh]);

  const sessionsByTable = useMemo(() => {
    const map = new Map<string, OwnerPosWorkspace['sessions'][number]>();
    for (const session of workspace?.sessions ?? []) {
      if (!['closed', 'voided'].includes(session.status)) map.set(session.tableId, session);
    }
    return map;
  }, [workspace]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await refresh(); setNotice(success); }
    catch (e) { setError(e instanceof Error ? e.message : 'Smart POS action failed.'); }
    finally { setBusy(false); }
  }

  async function openTable(tableId: string) {
    await run(() => callOwnerPosApi(restaurantId, '/pos/sessions/open', { tableId }), 'Table session opened.');
  }

  async function generateBill(session: OwnerPosWorkspace['sessions'][number]) {
    await run(async () => {
      await callOwnerPosApi(restaurantId, '/pos/sessions/request-bill', { tableSessionId: session.id });
      const generated = await callOwnerPosApi<{ bill: PosBill }>(restaurantId, '/pos/bills/generate', {
        tableSessionId: session.id,
        idempotencyKey: `bill_${crypto.randomUUID().replace(/-/g, '')}`,
        discountType,
        discountValue: Math.round((Number(discountValue) || 0) * 100),
        discountReason: discountReason.trim() || undefined,
      });
      setBillToPrint(generated.bill);
    }, 'Consolidated bill generated. Print it, then confirm successful printing to release the table.');
  }

  async function confirmPrinted() {
    if (!billToPrint) return;
    await run(async () => {
      await callOwnerPosApi(restaurantId, '/pos/bills/printed', { billId: billToPrint.id });
      setBillToPrint(null); setDiscountType('none'); setDiscountValue('0'); setDiscountReason('');
    }, 'Bill print recorded. Table released and available for the next customer.');
  }

  if (loading && !workspace) return <div className={panel}>Loading live table sessions…</div>;
  return <section className="space-y-4">
    <div className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-[#007E6B]">AUREVO · Smart POS</p><h2 className="mt-1 text-xl font-bold text-[#071D35]">Table & Billing Console</h2><p className="mt-1 text-sm text-[#617488]">Live table occupancy, order rounds and consolidated checkout.</p></div><button className="rounded-lg border px-4 py-2 text-sm" onClick={() => void refresh()} disabled={busy}>Refresh</button></div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Total tables', workspace?.tables.length ?? 0],
          ['Occupied', workspace?.tables.filter(t => sessionsByTable.has(t.id)).length ?? 0],
          ['Available', workspace?.tables.filter(t => t.active !== false && !sessionsByTable.has(t.id)).length ?? 0],
          ['Open sessions', workspace?.sessions.filter(s => !['closed','voided'].includes(s.status)).length ?? 0],
        ].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-[#F5F8FA] p-3"><p className="text-xs text-[#617488]">{label}</p><p className="mt-1 text-2xl font-bold text-[#071D35]">{String(value)}</p></div>)}
      </div>
    </div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    {billToPrint && <div className={panel+' space-y-3 border-[#007E6B]'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold text-[#007E6B]">FINAL BILL READY</p><h3 className="text-lg font-bold">{String(billToPrint.billNumber ?? '')} · Table {String(billToPrint.tableNumber ?? '')}</h3></div><p className="text-xl font-bold">{money(Number(billToPrint.totalMinor ?? 0),billToPrint.currency)}</p></div>
      <p className="text-sm text-[#617488]">Print the consolidated bill using the device print dialog or connected Bluetooth/LAN receipt printer. After the printer finishes, confirm below. AUREVO releases the table only after this confirmation.</p>
      <div className="flex flex-wrap gap-2"><button className={button} onClick={() => { try { printableBill(billToPrint, restaurant); } catch(e) { setError(e instanceof Error ? e.message : 'Unable to open print dialog.'); } }}>Print bill</button><button className="min-h-[42px] rounded-lg border px-4 py-2 text-sm font-semibold" disabled={busy} onClick={() => void confirmPrinted()}>Confirm successful print & release table</button></div>
    </div>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {(workspace?.tables ?? []).filter(t => t.active !== false).map(table => {
        const session = sessionsByTable.get(table.id);
        const orders = session ? (workspace?.orders ?? []).filter(o => (session.orderIds ?? []).includes(o.id)) : [];
        const activeBill = session?.activeBillId ? workspace?.bills.find(b => b.id === session.activeBillId) : undefined;
        const occupied = Boolean(session);
        return <article key={table.id} className={panel+' space-y-3'}>
          <div className="flex items-start justify-between gap-2"><div><h3 className="text-lg font-bold text-[#071D35]">{table.label || 'Table'} {table.tableNumber}</h3><p className="text-xs text-[#617488]">{table.seatCapacity ? `Seats ${table.seatCapacity}` : 'Dining table'}</p></div><span className={occupied?'rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800':'rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800'}>{occupied ? session?.status?.replace('_',' ') : 'Available'}</span></div>
          {session ? <>
            <div className="rounded-lg bg-[#F5F8FA] p-3 text-xs text-[#3D5268]"><p>Session: <span className="font-mono">{session.id.slice(0,10)}</span></p><p>Started: {dateLabel(session.openedAt)}</p><p>Order rounds: {orders.length ? [...new Set(orders.map(o=>o.roundNumber ?? 1))].length : 0}</p></div>
            <div className="space-y-2">{orders.map(o=><div key={o.id} className="border-b pb-2 text-xs"><div className="flex justify-between gap-2"><b>Round {o.roundNumber ?? 1} · {String(o.status)}</b><b>{money(o.totalMinor,o.currency)}</b></div><p className="mt-1 text-[#617488]">{o.items.map(line=>`${line.quantity}× ${line.name}`).join(', ') || 'All items cancelled'}</p></div>)}</div>
            {activeBill && <div className="rounded-lg border p-3 text-xs"><p>Bill {activeBill.billNumber} · {money(activeBill.totalMinor,activeBill.currency)} · Print count {Number(activeBill.printCount ?? 0)}</p><button type="button" className="mt-2 min-h-[38px] rounded-lg border border-[#007E6B] px-3 font-semibold text-[#007E6B]" onClick={() => setBillToPrint(activeBill)}>Open / reprint bill and finish checkout</button></div>}
            {!activeBill && <div className="space-y-2 border-t pt-3"><label className="block text-xs font-medium">Discount type<select className="mt-1 w-full rounded-lg border p-2" value={discountType} onChange={e=>setDiscountType(e.target.value as typeof discountType)}><option value="none">No discount</option><option value="flat">Flat amount (₹)</option><option value="percent">Percentage</option></select></label>{discountType!=='none'&&<><label className="block text-xs">Discount value<input type="number" min="0" step="0.01" className="mt-1 w-full rounded-lg border p-2" value={discountValue} onChange={e=>setDiscountValue(e.target.value)}/></label><label className="block text-xs">Reason<input className="mt-1 w-full rounded-lg border p-2" value={discountReason} onChange={e=>setDiscountReason(e.target.value)} placeholder="Optional reason"/></label></>}<button className={button+' w-full'} disabled={busy || orders.length===0} onClick={()=>void generateBill(session)}>Generate consolidated bill</button></div>}
          </> : <button className={button+' w-full'} disabled={busy} onClick={()=>void openTable(table.id)}>Open walk-in session</button>}
        </article>;
      })}
    </div>
    <div className={panel}><h3 className="font-semibold text-[#071D35]">Recent bills</h3><div className="mt-2 divide-y">{(workspace?.bills ?? []).slice().sort((a,b)=>String(b.createdAt??'').localeCompare(String(a.createdAt??''))).slice(0,10).map(b=><div key={b.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{String(b.billNumber ?? '')} · Table {String(b.tableNumber ?? '')}</span><b>{money(Number(b.totalMinor ?? 0),b.currency)}</b></div>)}</div></div>
  </section>;
}

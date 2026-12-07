import { useCallback, useEffect, useMemo, useState } from 'react';
import { callOwnerPosApi, loadOwnerPosWorkspace, type OwnerPosWorkspace } from '../../lib/firebase/owner';

const panel = 'rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm';
const button = 'min-h-[42px] rounded-lg bg-[#071D35] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const money = (minor: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format((Number(minor) || 0) / 100);
const dateLabel = (value: unknown) => {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value instanceof Date ? value : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('en-IN') : '—';
};

type PrinterConnection = 'system' | 'usb' | 'bluetooth' | 'lan' | 'wifi';
type PrinterProfile = { name: string; connection: PrinterConnection; address: string };
type PrinterProfiles = { kitchen: PrinterProfile; bill: PrinterProfile };
const defaultPrinterProfiles: PrinterProfiles = {
  kitchen: { name: 'Kitchen KOT Printer', connection: 'system', address: '' },
  bill: { name: 'Cashier Bill Printer', connection: 'system', address: '' },
};
type PosBill = OwnerPosWorkspace['bills'][number];

function escapePrintText(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function printableBill(bill: PosBill, restaurant: { name: string; legalName?: string; logoUrl?: string | null; address?: string; phone?: string; gstin?: string; fssaiLicenseNumber?: string }) {
  const rows = (bill.lineItems ?? []).map(line => `<tr><td class="item">${escapePrintText(line.name)}</td><td class="qty">${Number(line.quantity ?? 0)}</td><td class="rate">${money(Number(line.unitPriceMinor ?? 0), bill.currency)}</td><td class="amount">${money(Number(line.amountMinor ?? Number(line.unitPriceMinor ?? 0) * Number(line.quantity ?? 0)), bill.currency)}</td></tr>`).join('');
  const identity = restaurant.legalName?.trim() || restaurant.name;
  const logo = restaurant.logoUrl?.trim() ? `<img class="logo" src="${escapePrintText(restaurant.logoUrl)}" alt="${escapePrintText(restaurant.name)} logo">` : '';
  const contact = [restaurant.address?.trim(), restaurant.phone?.trim()].filter(Boolean).map(escapePrintText).join(' · ');
  const compliance = [restaurant.gstin?.trim() ? `GSTIN: ${escapePrintText(restaurant.gstin.trim().toUpperCase())}` : '', restaurant.fssaiLicenseNumber?.trim() ? `FSSAI: ${escapePrintText(restaurant.fssaiLicenseNumber.trim())}` : ''].filter(Boolean).join('<br>');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapePrintText(bill.billNumber)}</title><style>
    *{box-sizing:border-box}html,body{width:80mm;margin:0;padding:0;background:#fff;color:#000}
    body{font:11px/1.35 Arial,sans-serif;padding:4mm 3mm}
    .logo{display:block;max-width:34mm;max-height:18mm;object-fit:contain;margin:0 auto 5px}h1{text-align:center;font-size:16px;line-height:1.2;margin:0 0 5px;overflow-wrap:anywhere}
    p{text-align:center;margin:3px 0}.subtitle{font-size:11px;font-weight:bold;letter-spacing:.5px}
    .meta{font-size:10px;margin:7px 0}.rule{border:0;border-top:1px dashed #333;margin:7px 0}
    table{width:100%;border-collapse:collapse;table-layout:fixed;margin:7px 0}
    th,td{padding:4px 1px;border-bottom:1px dashed #bbb;text-align:left;vertical-align:top;overflow-wrap:anywhere}
    th{font-size:9px}th.item,td.item{width:43%}th.qty,td.qty{width:10%;text-align:center}th.rate,td.rate{width:21%;text-align:right}th.amount,td.amount{width:26%;text-align:right}
    .totals{font-size:10px;margin-top:8px}.total{font-size:15px;font-weight:bold;text-align:right;margin-top:8px}
    .thanks{text-align:center;font-size:10px;margin-top:12px}
    @media print{@page{size:80mm auto;margin:0}html,body{width:80mm!important;margin:0!important;padding:0!important}body{padding:4mm 3mm!important}}
  </style></head><body>${logo}<h1>${escapePrintText(identity)}</h1>${contact ? `<p>${contact}</p>` : ''}${compliance ? `<p class="meta">${compliance}</p>` : ''}<p class="subtitle">FINAL TABLE BILL</p><p>${escapePrintText(bill.billNumber)}</p><hr class="rule"><div class="meta">Table: <b>${escapePrintText(bill.tableNumber)}</b><br>Generated: ${escapePrintText(dateLabel(bill.createdAt))}</div><hr class="rule"><table><thead><tr><th class="item">Item</th><th class="qty">Qty</th><th class="rate">Rate</th><th class="amount">Amount</th></tr></thead><tbody>${rows}</tbody></table><hr class="rule"><div class="totals">Subtotal: ${money(Number(bill.subtotalMinor ?? 0), bill.currency)}<br>Discount: ${money(Number(bill.discountMinor ?? 0), bill.currency)}<br>Service charge: ${money(Number(bill.serviceChargeMinor ?? 0), bill.currency)}<br>Tax: ${money(Number(bill.taxMinor ?? 0), bill.currency)}<br>Round off: ${money(Number(bill.roundOffMinor ?? 0), bill.currency)}</div><div class="total">TOTAL: ${money(bill.totalMinor, bill.currency)}</div><hr class="rule"><p class="thanks">Thank you. Please pay at the counter.</p><script>window.onload=()=>window.print()<\/script></body></html>`;
  const popup = window.open('', '_blank', 'width=420,height=800');
  if (!popup) throw new Error('Allow pop-ups for AUREVO to print the bill.');
  popup.document.open(); popup.document.write(html); popup.document.close();
}

function printableKot(order: OwnerPosWorkspace['orders'][number], restaurantName: string) {
  const rows = (order.items ?? []).map(line => '<tr><td>' + escapePrintText(line.name) + '</td><td class="qty">' + Number(line.quantity ?? 0) + '</td></tr>' +
    (line.notes ? '<tr><td colspan="2" class="note">Note: ' + escapePrintText(line.notes) + '</td></tr>' : '')).join('');
  const html = '<!doctype html><html><head><meta charset="utf-8"><title>KOT ' + escapePrintText(order.id) + '</title><style>@page{size:80mm auto;margin:0}body{width:74mm;margin:0;padding:4mm 3mm;font:12px Arial,sans-serif;color:#000}h2,p{text-align:center;margin:4px 0}.meta{font-size:11px}.rule{border-top:1px dashed #000;margin:10px 0}table{width:100%;border-collapse:collapse}td{padding:6px 2px;border-bottom:1px dashed #aaa;font-weight:bold}.qty{text-align:right;width:20%}.note{font-size:10px;font-weight:normal}</style></head><body><h2>KITCHEN ORDER</h2><p>' + escapePrintText(restaurantName) + '</p><div class="rule"></div><p class="meta"><b>TABLE ' + escapePrintText(order.tableNumber) + '</b></p><p class="meta">Order: ' + escapePrintText(order.id.slice(0,10)) + ' · Round ' + Number(order.roundNumber ?? 1) + '</p><p class="meta">' + escapePrintText(dateLabel(order.createdAt)) + '</p><div class="rule"></div><table>' + rows + '</table><div class="rule"></div><p>Customer notes: ' + escapePrintText(order.customerNotes || '—') + '</p><script>window.onload=function(){window.print()}<\\/script></body></html>';
  const popup = window.open('', '_blank', 'width=420,height=700');
  if (!popup) throw new Error('Allow pop-ups for AUREVO to print KOT.');
  popup.document.open(); popup.document.write(html); popup.document.close();
}

export function SmartPosPanel({ restaurantId, restaurantName, restaurantLegalName, restaurantLogoUrl, restaurantAddress, restaurantPhone, restaurantGstin, restaurantFssaiLicenseNumber }: { restaurantId: string; restaurantName: string; restaurantLegalName?: string; restaurantLogoUrl?: string | null; restaurantAddress?: string; restaurantPhone?: string; restaurantGstin?: string; restaurantFssaiLicenseNumber?: string }) {
  const [workspace, setWorkspace] = useState<OwnerPosWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [discountType, setDiscountType] = useState<'none' | 'flat' | 'percent'>('none');
  const [discountValue, setDiscountValue] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [billToPrint, setBillToPrint] = useState<PosBill | null>(null);
  const [printerProfiles, setPrinterProfiles] = useState<PrinterProfiles>(() => {
    try {
      const saved = localStorage.getItem('aurevo-printers-' + restaurantId);
      if (!saved) return defaultPrinterProfiles;
      const parsed = JSON.parse(saved) as Partial<PrinterProfiles>;
      return {
        kitchen: { ...defaultPrinterProfiles.kitchen, ...(parsed.kitchen ?? {}) },
        bill: { ...defaultPrinterProfiles.bill, ...(parsed.bill ?? {}) },
      };
    } catch { return defaultPrinterProfiles; }
  });

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { setWorkspace(await loadOwnerPosWorkspace(restaurantId)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load Smart POS workspace.'); }
    finally { setLoading(false); }
  }, [restaurantId]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    try { localStorage.setItem('aurevo-printers-' + restaurantId, JSON.stringify(printerProfiles)); }
    catch { setError('Printer preferences could not be saved on this device.'); }
  }, [printerProfiles, restaurantId]);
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

  function updatePrinter(kind: 'kitchen' | 'bill', patch: Partial<PrinterProfile>) {
    setPrinterProfiles(current => ({ ...current, [kind]: { ...current[kind], ...patch } }));
  }

  function testPrinter(kind: 'kitchen' | 'bill') {
    const profile = printerProfiles[kind];
    const popup = window.open('', '_blank', 'width=420,height=650');
    if (!popup) { setError('Allow pop-ups for AUREVO to run a printer test.'); return; }
    const heading = kind === 'kitchen' ? 'KITCHEN KOT TEST' : 'FINAL BILL PRINTER TEST';
    const logo = restaurantLogoUrl?.trim() ? '<img class="logo" src="' + escapePrintText(restaurantLogoUrl) + '" alt="' + escapePrintText(restaurantName) + ' logo">' : '';
    const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + heading + '</title><style>@page{size:80mm auto;margin:0}body{width:74mm;margin:0;padding:4mm 3mm;font:12px Arial,sans-serif;color:#000}h2{text-align:center;font-size:16px}.logo{display:block;max-width:34mm;max-height:18mm;object-fit:contain;margin:0 auto 8px}.line{border-top:1px dashed #000;margin:12px 0}</style></head><body>' + logo + '<h2>' + heading + '</h2><div class="line"></div><p>Restaurant: ' + escapePrintText(restaurantName) + '</p><p>Profile: ' + escapePrintText(profile.name) + '</p><p>Connection: ' + escapePrintText(profile.connection.toUpperCase()) + '</p><p>Address: ' + escapePrintText(profile.address || 'Not configured') + '</p><div class="line"></div><p>80mm printer test page</p><script>window.onload=function(){window.print()}<\\/script></body></html>';
    popup.document.open(); popup.document.write(html); popup.document.close();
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
    }, 'Consolidated bill generated. Print the final bill to release the table.');
  }

  async function printAndRelease() {
    if (!billToPrint) return;
    const bill = billToPrint;
    await run(async () => {
      // The owner's Print action is the checkout trigger. The API atomically
      // records the print event and releases the table; payment stays outside AUREVO.
      printableBill(bill, { name: restaurantName, legalName: restaurantLegalName, logoUrl: restaurantLogoUrl, address: restaurantAddress, phone: restaurantPhone, gstin: restaurantGstin, fssaiLicenseNumber: restaurantFssaiLicenseNumber });
      await callOwnerPosApi(restaurantId, '/pos/bills/printed', { billId: bill.id });
      setBillToPrint(null); setDiscountType('none'); setDiscountValue('0'); setDiscountReason('');
    }, 'Final bill sent to the print dialog. Table released and available for the next customer.');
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
      <p className="text-sm text-[#617488]">Press Print bill & release table to open the 80mm print dialog and immediately mark the table Available. Payment is handled separately; KOT printing never releases a table.</p>
      <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={() => void printAndRelease()}>Print bill & release table</button></div>
    </div>}
    <section className={panel+' space-y-4'}>
      <div><h3 className="font-semibold text-[#071D35]">Separate printer profiles</h3><p className="mt-1 text-xs text-[#617488]">Kitchen KOT and cashier final bill have independent settings. Preferences are saved on this device for this restaurant.</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        {(['kitchen','bill'] as const).map(kind => {
          const profile = printerProfiles[kind];
          return <div key={kind} className="rounded-lg border border-[#E2E8F0] p-3 space-y-3">
            <div><h4 className="font-semibold">{kind === 'kitchen' ? 'Kitchen KOT printer' : 'Final bill printer'}</h4><p className="text-xs text-[#617488]">{kind === 'kitchen' ? 'Order preparation ticket' : '80mm consolidated customer bill'}</p></div>
            <label className="block text-xs font-medium">Printer name<input className="mt-1 w-full rounded-lg border p-2 text-sm" value={profile.name} onChange={e=>updatePrinter(kind,{name:e.target.value})}/></label>
            <label className="block text-xs font-medium">Connection type<select className="mt-1 w-full rounded-lg border p-2 text-sm" value={profile.connection} onChange={e=>updatePrinter(kind,{connection:e.target.value as PrinterConnection})}><option value="system">Device / browser print dialog</option><option value="usb">USB</option><option value="bluetooth">Bluetooth</option><option value="lan">LAN / Ethernet</option><option value="wifi">Wi-Fi</option></select></label>
            <label className="block text-xs font-medium">Device address / model (optional)<input className="mt-1 w-full rounded-lg border p-2 text-sm" placeholder="e.g. printer model or LAN IP" value={profile.address} onChange={e=>updatePrinter(kind,{address:e.target.value})}/></label>
            <button type="button" className="min-h-[40px] rounded-lg border border-[#007E6B] px-3 text-sm font-semibold text-[#007E6B]" onClick={()=>testPrinter(kind)}>Test print</button>
          </div>;
        })}
      </div>
      <p className="text-xs text-[#8A5A12]">Hardware note: Test print opens the device print dialog. USB/Bluetooth/LAN direct or silent printing and automatic KOT output require a compatible local print bridge or printer-specific integration; selecting a connection here does not mean hardware is connected. We will validate the actual printer model when available.</p>
    </section>

    <section className={panel+' space-y-3'}>
      <div><h3 className="font-semibold text-[#071D35]">Kitchen KOT queue</h3><p className="mt-1 text-xs text-[#617488]">New pending customer orders appear here automatically when the live POS refreshes. Print or reprint a kitchen ticket independently from the final bill.</p></div>
      {(workspace?.orders ?? []).filter(o => ['pending','preparing'].includes(String(o.status))).sort((a,b)=>String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))).length === 0
        ? <p className="rounded-lg bg-[#F5F8FA] p-3 text-sm text-[#617488]">No pending kitchen tickets.</p>
        : <div className="space-y-2">{(workspace?.orders ?? []).filter(o => ['pending','preparing'].includes(String(o.status))).sort((a,b)=>String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))).map(order=><div key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div><p className="font-semibold">Table {String(order.tableNumber)} · Round {Number(order.roundNumber ?? 1)}</p><p className="text-xs text-[#617488]">{order.items.map(line=>line.quantity+'× '+line.name).join(', ') || 'No active items'}</p><p className="text-xs text-[#617488]">Order {order.id.slice(0,10)} · {String(order.status)}</p></div><button type="button" className="min-h-[40px] rounded-lg border border-[#007E6B] px-3 text-sm font-semibold text-[#007E6B]" onClick={()=>{try{printableKot(order,restaurantName)}catch(e){setError(e instanceof Error?e.message:'Unable to open KOT print dialog.')}}}>Print / reprint KOT</button></div>)}</div>}
      <p className="text-xs text-[#8A5A12]">Automatic silent printing needs a compatible local print bridge/agent. Browser security blocks unattended popup printing; this queue is automatically refreshed and KOT can be printed from the dashboard until the bridge is connected.</p>
    </section>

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

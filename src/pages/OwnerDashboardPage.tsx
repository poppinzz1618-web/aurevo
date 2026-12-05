import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOutSession, subscribeToAuthSession, type AuthSession } from '../lib/firebase';
import { loadOwnerWorkspace, saveOwnerProfile, saveOwnerCategory, deleteOwnerCategory, saveOwnerMenuItem, deleteOwnerMenuItem, saveOwnerTable, updateOwnerOrderStatus, modifyOwnerOrderItems, createOwnerSupportTicket, saveRestaurantFeatureModules, uploadOwnerLogo, type OwnerWorkspace } from '../lib/firebase/owner';
import type { Order } from '../lib/firebase/types';
import { MenuCataloguePanel } from '../components/owner/MenuCataloguePanel';
import { BeveragesInventoryPanel } from '../components/owner/BeveragesInventoryPanel';
import { DailySnacksPanel } from '../components/owner/DailySnacksPanel';
import { PackagedInventoryPanel } from '../components/owner/PackagedInventoryPanel';
import { ExpiryBatchesPanel } from '../components/owner/ExpiryBatchesPanel';
import { AuditTrailPanel } from '../components/owner/AuditTrailPanel';
import { ReportsAnalyticsPanel } from '../components/owner/ReportsAnalyticsPanel';
import { SmartPosPanel } from '../components/owner/SmartPosPanel';
import { TableQrCodePreview } from '../components/qr/TableQrCodePreview';
import { TableQrPrintModal, type PrintableTableQrTarget } from '../components/qr/TableQrPrintModal';
import { buildCustomerMenuPath } from '../lib/qr';

type Tab = 'overview'|'profile'|'menu'|'beverages'|'tables'|'smartpos'|'orders'|'reports'|'features'|'snacks'|'packaged'|'expiry'|'audit'|'support';
const btn = 'rounded-lg bg-[#071D35] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const field = 'w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm';
const panel = 'rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm';
const money = (minor:number,currency:string) => new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(minor/100);

export function OwnerDashboardPage() {
  const navigate = useNavigate();
  const [session,setSession] = useState<AuthSession|null>(null);
  const [data,setData] = useState<OwnerWorkspace|null>(null);
  const [tab,setTab] = useState<Tab>('overview');
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [logoUploading,setLogoUploading] = useState(false);
  const [message,setMessage] = useState('');
  const [category,setCategory] = useState({name:'',description:'',sortOrder:'0',isVisible:true});
  const [item,setItem] = useState({categoryId:'',name:'',description:'',price:'0',purchaseCost:'',imageUrl:'',isAvailable:true,isPublished:true,dietaryTags:''});
  const [table,setTable] = useState({tableNumber:'',label:'Table',seatCapacity:'2',active:true});
  const [ticket,setTicket] = useState('');
  const [editingOrderId,setEditingOrderId] = useState<string|null>(null);
  const [editQuantities,setEditQuantities] = useState<Record<string,string>>({});
  const [cancelReason,setCancelReason] = useState('');
  const [printQrTarget,setPrintQrTarget] = useState<PrintableTableQrTarget|null>(null);
  const [selectedModules,setSelectedModules] = useState<string[]>([]);
  const [profile,setProfile] = useState({name:'',description:'',address:'',phone:'',openingHours:'',legalName:'',gstin:'',fssaiLicenseNumber:'',currency:'INR',timezone:'Asia/Kolkata',logoUrl:'',coverImageUrl:''});

  const refresh = useCallback(async (restaurantId:string) => {
    setLoading(true);
    try {
      const next = await loadOwnerWorkspace(restaurantId);
      setData(next);
      setSelectedModules(next.enabledModules);
      setProfile({name:next.restaurant.name,description:next.restaurant.description,address:next.restaurant.address,phone:next.restaurant.phone,openingHours:next.restaurant.openingHours,legalName:next.restaurant.legalName??'',gstin:next.restaurant.gstin??'',fssaiLicenseNumber:next.restaurant.fssaiLicenseNumber??'',currency:next.restaurant.currency,timezone:next.restaurant.timezone,logoUrl:next.restaurant.logoUrl??'',coverImageUrl:next.restaurant.coverImageUrl??''});
      setMessage('');
    } catch(e) { setMessage(e instanceof Error ? e.message : 'Unable to load restaurant workspace.'); }
    finally { setLoading(false); }
  },[]);

  useEffect(() => subscribeToAuthSession(next => {
    if (!next || next.role !== 'restaurant_owner' || !next.restaurantId) { setSession(null); navigate('/owner/login',{replace:true}); return; }
    setSession(next); void refresh(next.restaurantId);
  }),[navigate,refresh]);

  async function act(work:()=>Promise<void>,success:string) {
    if (!session?.restaurantId) return;
    setBusy(true); setMessage('');
    try { await work(); await refresh(session.restaurantId); setMessage(success); }
    catch(e) { setMessage(e instanceof Error ? e.message : 'Action failed. Check your permissions and try again.'); }
    finally { setBusy(false); }
  }

  async function uploadLogo(file:File) {
    if (!session?.restaurantId) return;
    setLogoUploading(true); setMessage('');
    try {
      const logoUrl = await uploadOwnerLogo(session.restaurantId, file);
      await saveOwnerProfile(session.restaurantId, { logoUrl });
      setProfile(current => ({ ...current, logoUrl }));
      await refresh(session.restaurantId);
      setMessage('Restaurant logo uploaded and saved. It will appear on the restaurant bill.');
    } catch(error) { setMessage(error instanceof Error ? error.message : 'Logo upload failed.'); }
    finally { setLogoUploading(false); }
  }
  async function saveProfile(e:FormEvent) { e.preventDefault(); if(profile.gstin.trim() && !/^[0-9A-Z]{15}$/.test(profile.gstin.trim().toUpperCase())) { setMessage('Enter a valid 15-character GSTIN or leave it blank.'); return; } if(profile.fssaiLicenseNumber.trim() && !/^[0-9]{14}$/.test(profile.fssaiLicenseNumber.trim())) { setMessage('FSSAI licence number must contain exactly 14 digits.'); return; } await act(()=>saveOwnerProfile(session!.restaurantId!,{...profile,gstin:profile.gstin.trim().toUpperCase(),legalName:profile.legalName.trim(),fssaiLicenseNumber:profile.fssaiLicenseNumber.trim(),logoUrl:profile.logoUrl||null,coverImageUrl:profile.coverImageUrl||null}), 'Restaurant profile and tax details saved.'); }
  async function addCategory(e:FormEvent) { e.preventDefault(); await act(()=>saveOwnerCategory(session!.restaurantId!,{...category,sortOrder:Number(category.sortOrder)}),'Category saved.'); setCategory({name:'',description:'',sortOrder:'0',isVisible:true}); }
  async function addItem(e:FormEvent) { e.preventDefault(); const selected=data?.categories.find(c=>c.id===item.categoryId); if(!selected) {setMessage('Create and select a category first.');return;} await act(()=>saveOwnerMenuItem(session!.restaurantId!,{...item,price:Number(item.price),purchaseCost:item.purchaseCost.trim()===''?null:Number(item.purchaseCost),currency:data!.restaurant.currency,categoryVisible:selected.isVisible,dietaryTags:item.dietaryTags.split(',').map(x=>x.trim()).filter(Boolean),sortOrder:data!.items.length}), 'Menu item saved.'); setItem({categoryId:'',name:'',description:'',price:'0',purchaseCost:'',imageUrl:'',isAvailable:true,isPublished:true,dietaryTags:''}); }
  async function addTable(e:FormEvent) { e.preventDefault(); await act(()=>saveOwnerTable(session!.restaurantId!,data!.restaurant.slug,{...table,seatCapacity:Number(table.seatCapacity)}),'Table and QR link created.'); setTable({tableNumber:'',label:'Table',seatCapacity:'2',active:true}); }
  async function saveOrderItems(orderId:string) {
    const order = data?.orders.find(candidate => candidate.id === orderId);
    if (!order || !session?.restaurantId) return;
    const items = order.items.map(line => ({ menuItemId: line.menuItemId, quantity: Number(editQuantities[line.menuItemId] ?? line.quantity) }));
    if (items.some(line => !Number.isInteger(line.quantity) || line.quantity < 0 || line.quantity > 99)) {
      setMessage('Enter a valid quantity for every item.'); return;
    }
    await act(() => modifyOwnerOrderItems(session.restaurantId!, orderId, items, cancelReason), 'Order items updated. Cancellation details saved for reports.');
    setEditingOrderId(null); setEditQuantities({}); setCancelReason('');
  }
  async function addTicket(e:FormEvent) { e.preventDefault(); if(!session) return; await act(()=>createOwnerSupportTicket(session.restaurantId!,session.uid,ticket),'Support request submitted.'); setTicket(''); }

  const tabs:Tab[]=['overview','profile','menu','beverages','tables','smartpos','orders','reports','features',...(data?.enabledModules.includes('daily_snacks')?['snacks' as Tab]:[]),...(data?.enabledModules.includes('packaged_inventory')?['packaged' as Tab]:[]),...(data?.enabledModules.includes('expiry_batches')?['expiry' as Tab]:[]),'audit','support'];
  const labels:Record<Tab,string>={overview:'Overview',profile:'Restaurant profile',menu:'Menu catalogue',beverages:'Common Beverages & Stock',tables:'Tables & QR',smartpos:'Smart POS',orders:'Orders',reports:'Reports & Analytics',features:'Feature settings',snacks:'Daily Snacks',packaged:'Packaged Inventory',expiry:'Expiry & Batches',audit:'Audit Trail',support:'Support'};
  return <main className="min-h-screen overflow-x-hidden bg-[#F5F8FA] px-3 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex min-w-0 flex-col items-stretch justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:p-5">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-[#007E6B]">AUREVO · Restaurant workspace</p><h1 className="mt-1 text-2xl font-bold text-[#071D35]">{data?.restaurant.name??'Owner Portal'}</h1><p className="break-all text-xs text-[#617488]">{session?.email} · Tenant {session?.restaurantId}</p></div>
        <button className="min-h-11 shrink-0 self-start rounded-lg border px-4 py-2 text-sm sm:self-auto" onClick={async()=>{await signOutSession();navigate('/owner/login',{replace:true});}}>Sign out</button>
      </header>
      <nav aria-label="Restaurant workspace sections" className="flex max-w-full gap-2 overflow-x-auto pb-2 [-webkit-overflow-scrolling:touch] md:flex-wrap md:overflow-visible">{tabs.map(t=><button key={t} onClick={()=>setTab(t)} aria-current={tab===t?'page':undefined} className={(tab===t?btn:'rounded-lg border border-[#D7E0E8] bg-white px-4 py-2 text-sm text-[#071D35]')+' min-h-11 shrink-0 whitespace-nowrap'}>{labels[t]}</button>)}</nav>
      {message&&<div role="status" className="rounded-lg border border-[#B7E4D6] bg-[#EFFAF6] p-3 text-sm text-[#075E4F]">{message}</div>}
      {loading?<div className={panel}>Loading your tenant workspace…</div>:!data?<div className={panel}>Workspace data is unavailable. Check the owner custom claim and tenant assignment.</div>:<>
      {tab==='overview'&&<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[['Menu items',data.items.length],['Beverages',data.beverages.length],['Categories',data.categories.length],['Tables',data.tables.length],['Open orders',data.orders.filter(o=>!['served','cancelled'].includes(o.status)).length]].map(([label,value])=><div className={panel} key={String(label)}><p className="text-sm text-[#617488]">{label}</p><p className="mt-2 text-3xl font-bold text-[#071D35]">{value}</p></div>)}
        <div className={panel+' sm:col-span-2 lg:col-span-4'}><h2 className="font-semibold">Tenant status</h2><p className="mt-2 text-sm text-[#617488]">Account: {data.restaurant.status} · Menu: {data.restaurant.menuPublished?'Published':'Not published'} · Public URL: /menu/{data.restaurant.slug}</p><p className="mt-1 text-xs text-[#617488]">Your data is scoped to this restaurant tenant.</p></div>
      </section>}
      {tab==='profile'&&<form onSubmit={saveProfile} className={panel+' grid gap-3 sm:grid-cols-2'}><h2 className="sm:col-span-2 font-semibold">Restaurant profile, legal details & branding</h2><p className="sm:col-span-2 text-xs text-[#617488]">GSTIN and FSSAI details are optional. Add them when applicable; older restaurant profiles remain compatible.</p><div className="sm:col-span-2 rounded-lg border border-[#D7E0E8] p-3"><label className="block text-xs font-semibold text-[#3D5268]">Restaurant logo (PNG, JPG or WebP · max 3 MB)<input className="mt-2 block w-full text-sm" type="file" accept="image/png,image/jpeg,image/webp" disabled={logoUploading||busy} onChange={e=>{const file=e.currentTarget.files?.[0];if(file) void uploadLogo(file);e.currentTarget.value='';}}/></label>{logoUploading&&<p className="mt-2 text-xs text-[#007E6B]">Uploading logo…</p>}{profile.logoUrl&&<img src={profile.logoUrl} alt="Restaurant logo preview" className="mt-3 max-h-20 max-w-40 object-contain"/>}</div>{(['name','description','address','phone','openingHours','legalName','gstin','fssaiLicenseNumber','currency','timezone','coverImageUrl'] as const).map(k=><label key={k} className="text-xs font-medium text-[#3D5268]">{k}<input className={field+' mt-1'} value={profile[k]} onChange={e=>setProfile(p=>({...p,[k]:e.target.value}))}/></label>)}<button className={btn+' sm:col-span-2'} disabled={busy}>Save profile</button></form>}
      {tab==='menu'&&<MenuCataloguePanel data={data} restaurantId={session!.restaurantId!} onRefresh={()=>refresh(session!.restaurantId!)} />}
      {tab==='beverages'&&<BeveragesInventoryPanel data={data} restaurantId={session!.restaurantId!} onRefresh={()=>refresh(session!.restaurantId!)} />}
      {tab==='tables'&&<div className="space-y-4">
        <form onSubmit={addTable} className={panel+' space-y-3'}>
          <h2 className="font-semibold">Create table & QR route</h2>
          <input required className={field} placeholder="Table number" value={table.tableNumber} onChange={e=>setTable(p=>({...p,tableNumber:e.target.value}))}/>
          <input required className={field} placeholder="Label" value={table.label} onChange={e=>setTable(p=>({...p,label:e.target.value}))}/>
          <input min="1" max="100" type="number" className={field} value={table.seatCapacity} onChange={e=>setTable(p=>({...p,seatCapacity:e.target.value}))}/>
          <button className={btn} disabled={busy}>Create table</button>
        </form>
        <section className={panel+' space-y-3'}>
          <div><h2 className="font-semibold">Table QR codes</h2><p className="mt-1 text-xs text-[#617488]">Each table has its own scannable QR. Download or print it and place it on the table.</p></div>
          {data.tables.length===0?<p className="text-sm text-[#617488]">No tables configured yet.</p>:data.tables.map(t=><TableQrCodePreview key={t.id} restaurantName={data.restaurant.name} restaurantSlug={data.restaurant.slug} tableNumber={t.tableNumber} tableLabel={t.label} seatCapacity={t.seatCapacity} qrPath={t.qrPath||buildCustomerMenuPath(data.restaurant.slug,t.tableNumber)} onPrint={target=>{setPrintQrTarget(target);requestAnimationFrame(()=>requestAnimationFrame(()=>window.print()));}} />)}
        </section>
        <TableQrPrintModal target={printQrTarget} onClose={()=>setPrintQrTarget(null)}/>
      </div>}
      {tab==='orders'&&<div className={panel}><h2 className="mb-3 font-semibold">Live orders</h2>{data.orders.length===0?<p className="text-sm text-[#617488]">No orders yet.</p>:data.orders.map((o:Order)=><div key={o.id} className="border-b py-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold">#{o.id.slice(0,8)} · Table {o.tableNumber} · Round {o.roundNumber??1}</p><p className="text-xs text-[#617488]">{o.items.map(i=>i.name+' × '+i.quantity).join(', ') || 'All items cancelled'} · ${money(o.totalMinor,o.currency)}</p><p className="text-xs">Status: {o.status}</p></div><div className="flex flex-wrap gap-2"><select className={field+' max-w-40'} value={o.status} onChange={e=>void act(()=>updateOwnerOrderStatus(session!.restaurantId!,o.id,e.target.value as Order['status']),'Order status updated.')}><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="preparing">Preparing</option><option value="ready">Ready</option><option value="served">Served</option><option value="cancelled" disabled>Cancelled</option></select>{['pending','confirmed'].includes(o.status)&&!o.billId&&<button className={btn} onClick={()=>{setEditingOrderId(editingOrderId===o.id?null:o.id);setEditQuantities(Object.fromEntries(o.items.map(line=>[line.menuItemId,String(line.quantity)])));setCancelReason('');}}>Edit items</button>}</div></div>{editingOrderId===o.id&&<div className="mt-3 rounded-lg bg-[#F5F8FA] p-3"><p className="mb-2 text-sm font-semibold">Reduce quantity or set 0 to cancel an item</p>{o.items.map(line=><label key={line.menuItemId} className="mb-2 flex items-center justify-between gap-3 text-sm"><span>{line.name} · {money(line.unitPriceMinor,o.currency)}</span><input aria-label={'Remaining quantity for '+line.name} type="number" min="0" max={line.quantity} className={field+' max-w-24'} value={editQuantities[line.menuItemId]??String(line.quantity)} onChange={e=>setEditQuantities(current=>({...current,[line.menuItemId]:e.target.value}))}/></label>)}<input required minLength={3} maxLength={200} className={field+' mt-2'} placeholder="Reason for item cancellation" value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/><div className="mt-3 flex gap-2"><button className={btn} disabled={busy||cancelReason.trim().length<3} onClick={()=>void saveOrderItems(o.id)}>Save changes</button><button className="rounded-lg border px-4 py-2 text-sm" onClick={()=>setEditingOrderId(null)}>Close</button></div><p className="mt-2 text-xs text-[#617488]">Editing is locked after preparation starts or billing begins. Quantity increases are not allowed in this cancellation flow.</p></div>}{(o.itemCancellations?.length??0)>0&&<p className="mt-2 text-xs text-red-700">Cancelled: {o.itemCancellations!.map(entry=>entry.name+' × '+entry.cancelledQuantity).join(', ')}</p>}</div>)}</div>}
      {tab==='smartpos'&&<SmartPosPanel restaurantId={session!.restaurantId!} restaurantName={data.restaurant.name} restaurantLegalName={data.restaurant.legalName} restaurantLogoUrl={data.restaurant.logoUrl} restaurantAddress={data.restaurant.address} restaurantPhone={data.restaurant.phone} restaurantGstin={data.restaurant.gstin} restaurantFssaiLicenseNumber={data.restaurant.fssaiLicenseNumber} />}
      {tab==='audit'&&<AuditTrailPanel restaurantId={session!.restaurantId!} />}
      {tab==='expiry'&&<ExpiryBatchesPanel restaurantId={session!.restaurantId!} currency={data.restaurant.currency} />}
      {tab==='packaged'&&<PackagedInventoryPanel restaurantId={session!.restaurantId!} currency={data.restaurant.currency} />}
      {tab==='snacks'&&<DailySnacksPanel restaurantId={session!.restaurantId!} timezone={data.restaurant.timezone} menuItems={data.items} orders={data.orders} />}
      {tab==='features'&&<section className={panel+' space-y-4'}><div><h2 className="font-semibold text-[#071D35]">Optional restaurant modules</h2><p className="mt-1 text-sm text-[#617488]">Enable only the tools this restaurant needs. Turning a module off hides its workspace entry; it does not delete its records or reports. You can enable it again later.</p></div><div className="space-y-3">{[{id:'daily_snacks',name:'Daily Snacks Production & Returns',description:'Daily opening stock, production, sales deduction, closing returns and wastage reports.'},{id:'packaged_inventory',name:'Packaged Products & Barcode Inventory',description:'Packaged snacks, barcode lookup/scanning, purchase and selling rates, stock and margin tracking.'},{id:'expiry_batches',name:'Expiry & Batch Management',description:'Batch-wise receiving, expiry dates, FIFO stock movement and expiry alerts.'}].map(module=><label key={module.id} className="flex cursor-pointer gap-3 rounded-lg border border-[#D7E0E8] p-3"><input type="checkbox" className="mt-1 h-4 w-4 accent-[#007E6B]" checked={selectedModules.includes(module.id)} onChange={e=>setSelectedModules(current=>e.target.checked?[...current,module.id]:current.filter(id=>id!==module.id))}/><span><span className="block text-sm font-semibold text-[#071D35]">{module.name}</span><span className="mt-1 block text-xs text-[#617488]">{module.description}</span></span></label>)}</div><p className="text-xs text-[#617488]">Enabled now: {selectedModules.length} of 3. Module data remains tenant-isolated and is preserved when disabled.</p><button type="button" className={btn} disabled={busy} onClick={()=>void act(()=>saveRestaurantFeatureModules(session!.restaurantId!,selectedModules),'Restaurant feature settings saved.')}>Save feature settings</button></section>}
      {tab==='reports'&&<ReportsAnalyticsPanel orders={data.orders} categories={[...data.categories, ...(data.beverages.length?[{id:'common-beverages',restaurantId:data.restaurant.id,name:'Common Beverages',description:'',sortOrder:9999,isVisible:true,createdAt:data.restaurant.createdAt,updatedAt:data.restaurant.updatedAt}]:[])]} menuItems={[...data.items, ...data.beverages.map(b=>({id:b.id,restaurantId:b.restaurantId,categoryId:'common-beverages',itemType:'beverage' as const,name:b.name,description:b.description,priceMinor:b.priceMinor,currency:b.currency,imageUrl:b.imageUrl,isAvailable:b.isAvailable,isPublished:b.isPublished,categoryVisible:true,dietaryTags:[],sortOrder:b.sortOrder,createdAt:b.createdAt,updatedAt:b.updatedAt}))]} currency={data.restaurant.currency} timezone={data.restaurant.timezone} />}
      {tab==='support'&&<div className="grid gap-4 lg:grid-cols-2"><form onSubmit={addTicket} className={panel+' space-y-3'}><h2 className="font-semibold">Contact AUREVO support</h2><textarea required minLength={3} maxLength={200} className={field} rows={4} placeholder="Describe your request" value={ticket} onChange={e=>setTicket(e.target.value)}/><button className={btn} disabled={busy}>Submit ticket</button></form><div className={panel}><h2 className="mb-3 font-semibold">Your support tickets</h2>{data.tickets.map(t=><p key={t.id} className="border-b py-2 text-sm">{t.subject} · {t.status} · {t.priority}</p>)}</div></div>}
      </>}
    </div>
  </main>;
}

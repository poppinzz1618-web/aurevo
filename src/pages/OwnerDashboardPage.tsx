import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOutSession, subscribeToAuthSession, type AuthSession } from '../lib/firebase';
import { loadOwnerWorkspace, saveOwnerProfile, saveOwnerCategory, deleteOwnerCategory, saveOwnerMenuItem, deleteOwnerMenuItem, saveOwnerTable, updateOwnerOrderStatus, createOwnerSupportTicket, type OwnerWorkspace } from '../lib/firebase/owner';
import type { Order } from '../lib/firebase/types';

type Tab = 'overview'|'profile'|'menu'|'tables'|'orders'|'support';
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
  const [message,setMessage] = useState('');
  const [category,setCategory] = useState({name:'',description:'',sortOrder:'0',isVisible:true});
  const [item,setItem] = useState({categoryId:'',name:'',description:'',price:'0',imageUrl:'',isAvailable:true,isPublished:true,dietaryTags:''});
  const [table,setTable] = useState({tableNumber:'',label:'Table',seatCapacity:'2',active:true});
  const [ticket,setTicket] = useState('');
  const [profile,setProfile] = useState({name:'',description:'',address:'',phone:'',openingHours:'',currency:'INR',timezone:'Asia/Kolkata',logoUrl:'',coverImageUrl:''});

  const refresh = useCallback(async (restaurantId:string) => {
    setLoading(true);
    try {
      const next = await loadOwnerWorkspace(restaurantId);
      setData(next);
      setProfile({name:next.restaurant.name,description:next.restaurant.description,address:next.restaurant.address,phone:next.restaurant.phone,openingHours:next.restaurant.openingHours,currency:next.restaurant.currency,timezone:next.restaurant.timezone,logoUrl:next.restaurant.logoUrl??'',coverImageUrl:next.restaurant.coverImageUrl??''});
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

  async function saveProfile(e:FormEvent) { e.preventDefault(); await act(()=>saveOwnerProfile(session!.restaurantId!,{...profile,logoUrl:profile.logoUrl||null,coverImageUrl:profile.coverImageUrl||null}), 'Restaurant profile saved.'); }
  async function addCategory(e:FormEvent) { e.preventDefault(); await act(()=>saveOwnerCategory(session!.restaurantId!,{...category,sortOrder:Number(category.sortOrder)}),'Category saved.'); setCategory({name:'',description:'',sortOrder:'0',isVisible:true}); }
  async function addItem(e:FormEvent) { e.preventDefault(); const selected=data?.categories.find(c=>c.id===item.categoryId); if(!selected) {setMessage('Create and select a category first.');return;} await act(()=>saveOwnerMenuItem(session!.restaurantId!,{...item,price:Number(item.price),currency:data!.restaurant.currency,categoryVisible:selected.isVisible,dietaryTags:item.dietaryTags.split(',').map(x=>x.trim()).filter(Boolean),sortOrder:data!.items.length}), 'Menu item saved.'); setItem({categoryId:'',name:'',description:'',price:'0',imageUrl:'',isAvailable:true,isPublished:true,dietaryTags:''}); }
  async function addTable(e:FormEvent) { e.preventDefault(); await act(()=>saveOwnerTable(session!.restaurantId!,data!.restaurant.slug,{...table,seatCapacity:Number(table.seatCapacity)}),'Table and QR link created.'); setTable({tableNumber:'',label:'Table',seatCapacity:'2',active:true}); }
  async function addTicket(e:FormEvent) { e.preventDefault(); if(!session) return; await act(()=>createOwnerSupportTicket(session.restaurantId!,session.uid,ticket),'Support request submitted.'); setTicket(''); }

  const tabs:Tab[]=['overview','profile','menu','tables','orders','support'];
  const labels:Record<Tab,string>={overview:'Overview',profile:'Restaurant profile',menu:'Menu catalogue',tables:'Tables & QR',orders:'Orders',support:'Support'};
  return <main className="min-h-screen bg-[#F5F8FA] px-4 py-8 sm:px-8">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-[#007E6B]">AUREVO · Restaurant workspace</p><h1 className="mt-1 text-2xl font-bold text-[#071D35]">{data?.restaurant.name??'Owner Portal'}</h1><p className="text-xs text-[#617488]">{session?.email} · Tenant {session?.restaurantId}</p></div>
        <button className="rounded-lg border px-4 py-2 text-sm" onClick={async()=>{await signOutSession();navigate('/owner/login',{replace:true});}}>Sign out</button>
      </header>
      <nav className="flex flex-wrap gap-2">{tabs.map(t=><button key={t} onClick={()=>setTab(t)} className={tab===t?btn:'rounded-lg border border-[#D7E0E8] bg-white px-4 py-2 text-sm text-[#071D35]'}>{labels[t]}</button>)}</nav>
      {message&&<div role="status" className="rounded-lg border border-[#B7E4D6] bg-[#EFFAF6] p-3 text-sm text-[#075E4F]">{message}</div>}
      {loading?<div className={panel}>Loading your tenant workspace…</div>:!data?<div className={panel}>Workspace data is unavailable. Check the owner custom claim and tenant assignment.</div>:<>
      {tab==='overview'&&<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[['Menu items',data.items.length],['Categories',data.categories.length],['Tables',data.tables.length],['Open orders',data.orders.filter(o=>!['served','cancelled'].includes(o.status)).length]].map(([label,value])=><div className={panel} key={String(label)}><p className="text-sm text-[#617488]">{label}</p><p className="mt-2 text-3xl font-bold text-[#071D35]">{value}</p></div>)}
        <div className={panel+' sm:col-span-2 lg:col-span-4'}><h2 className="font-semibold">Tenant status</h2><p className="mt-2 text-sm text-[#617488]">Account: {data.restaurant.status} · Menu: {data.restaurant.menuPublished?'Published':'Not published'} · Public URL: /menu/{data.restaurant.slug}</p><p className="mt-1 text-xs text-[#617488]">Your data is scoped to this restaurant tenant.</p></div>
      </section>}
      {tab==='profile'&&<form onSubmit={saveProfile} className={panel+' grid gap-3 sm:grid-cols-2'}><h2 className="sm:col-span-2 font-semibold">Restaurant profile & branding</h2>{(['name','description','address','phone','openingHours','currency','timezone','logoUrl','coverImageUrl'] as const).map(k=><label key={k} className="text-xs font-medium text-[#3D5268]">{k}<input className={field+' mt-1'} value={profile[k]} onChange={e=>setProfile(p=>({...p,[k]:e.target.value}))}/></label>)}<button className={btn+' sm:col-span-2'} disabled={busy}>Save profile</button></form>}
      {tab==='menu'&&<div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={addCategory} className={panel+' space-y-3'}><h2 className="font-semibold">Add category</h2><input required className={field} placeholder="Category name" value={category.name} onChange={e=>setCategory(p=>({...p,name:e.target.value}))}/><input className={field} placeholder="Description" value={category.description} onChange={e=>setCategory(p=>({...p,description:e.target.value}))}/><input className={field} type="number" placeholder="Sort order" value={category.sortOrder} onChange={e=>setCategory(p=>({...p,sortOrder:e.target.value}))}/><label className="flex gap-2 text-sm"><input type="checkbox" checked={category.isVisible} onChange={e=>setCategory(p=>({...p,isVisible:e.target.checked}))}/>Visible on customer menu</label><button className={btn} disabled={busy}>Add category</button></form>
        <form onSubmit={addItem} className={panel+' space-y-3'}><h2 className="font-semibold">Add menu item</h2><select required className={field} value={item.categoryId} onChange={e=>setItem(p=>({...p,categoryId:e.target.value}))}><option value="">Select category</option>{data.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><input required className={field} placeholder="Item name" value={item.name} onChange={e=>setItem(p=>({...p,name:e.target.value}))}/><input className={field} placeholder="Description" value={item.description} onChange={e=>setItem(p=>({...p,description:e.target.value}))}/><input required min="0" step="0.01" type="number" className={field} placeholder="Price" value={item.price} onChange={e=>setItem(p=>({...p,price:e.target.value}))}/><input className={field} placeholder="Image URL (optional)" value={item.imageUrl} onChange={e=>setItem(p=>({...p,imageUrl:e.target.value}))}/><input className={field} placeholder="Dietary tags, comma separated" value={item.dietaryTags} onChange={e=>setItem(p=>({...p,dietaryTags:e.target.value}))}/><label className="flex gap-2 text-sm"><input type="checkbox" checked={item.isAvailable} onChange={e=>setItem(p=>({...p,isAvailable:e.target.checked}))}/>Available</label><label className="flex gap-2 text-sm"><input type="checkbox" checked={item.isPublished} onChange={e=>setItem(p=>({...p,isPublished:e.target.checked}))}/>Published</label><button className={btn} disabled={busy||!data.categories.length}>Add menu item</button></form>
        <div className={panel+' lg:col-span-2'}><h2 className="mb-3 font-semibold">Current catalogue</h2>{data.categories.map(c=><div key={c.id} className="border-b py-2"><div className="flex items-center justify-between gap-2"><strong className="text-sm">{c.name}</strong><button className="text-xs text-red-700" onClick={()=>void act(()=>deleteOwnerCategory(session!.restaurantId!,c.id),'Category deleted.')}>Delete category</button></div>{data.items.filter(i=>i.categoryId===c.id).map(i=><div key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 pl-3 text-sm"><span>{i.name} · {money(i.priceMinor,i.currency)} · {i.isPublished?'Published':'Draft'} · {i.isAvailable?'Available':'Unavailable'}</span><button className="text-xs text-red-700" onClick={()=>void act(()=>deleteOwnerMenuItem(session!.restaurantId!,i.id),'Menu item deleted.')}>Delete</button></div>)}</div>)}</div>
      </div>}
      {tab==='tables'&&<div className="grid gap-4 lg:grid-cols-2"><form onSubmit={addTable} className={panel+' space-y-3'}><h2 className="font-semibold">Create table & QR route</h2><input required className={field} placeholder="Table number" value={table.tableNumber} onChange={e=>setTable(p=>({...p,tableNumber:e.target.value}))}/><input required className={field} placeholder="Label" value={table.label} onChange={e=>setTable(p=>({...p,label:e.target.value}))}/><input min="1" max="100" type="number" className={field} value={table.seatCapacity} onChange={e=>setTable(p=>({...p,seatCapacity:e.target.value}))}/><button className={btn} disabled={busy}>Create table</button></form><div className={panel}><h2 className="mb-3 font-semibold">Table QR links</h2>{data.tables.map(t=><div key={t.id} className="border-b py-3"><p className="text-sm font-medium">{t.label} · {t.tableNumber}</p><p className="break-all text-xs text-[#007E6B]">{location.origin}/menu/{data.restaurant.slug}?table={encodeURIComponent(t.tableNumber)}</p><button className="mt-1 text-xs underline" onClick={()=>void navigator.clipboard?.writeText(location.origin+'/menu/'+data.restaurant.slug+'?table='+encodeURIComponent(t.tableNumber))}>Copy QR URL</button></div>)}</div></div>}
      {tab==='orders'&&<div className={panel}><h2 className="mb-3 font-semibold">Live orders</h2>{data.orders.length===0?<p className="text-sm text-[#617488]">No orders yet.</p>:data.orders.map((o:Order)=><div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3"><div><p className="text-sm font-semibold">#{o.id.slice(0,8)} · Table {o.tableNumber}</p><p className="text-xs text-[#617488]">{o.items.map(i=>i.name+' × '+i.quantity).join(', ')} · {money(o.totalMinor,o.currency)}</p><p className="text-xs">Status: {o.status}</p></div><select className={field+' max-w-44'} value={o.status} onChange={e=>void act(()=>updateOwnerOrderStatus(session!.restaurantId!,o.id,e.target.value as Order['status']),'Order status updated.')}><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="preparing">Preparing</option><option value="ready">Ready</option><option value="served">Served</option><option value="cancelled">Cancelled</option></select></div>)}</div>}
      {tab==='support'&&<div className="grid gap-4 lg:grid-cols-2"><form onSubmit={addTicket} className={panel+' space-y-3'}><h2 className="font-semibold">Contact AUREVO support</h2><textarea required minLength={3} maxLength={200} className={field} rows={4} placeholder="Describe your request" value={ticket} onChange={e=>setTicket(e.target.value)}/><button className={btn} disabled={busy}>Submit ticket</button></form><div className={panel}><h2 className="mb-3 font-semibold">Your support tickets</h2>{data.tickets.map(t=><p key={t.id} className="border-b py-2 text-sm">{t.subject} · {t.status} · {t.priority}</p>)}</div></div>}
      </>}
    </div>
  </main>;
}

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, Building2, CreditCard, LifeBuoy, LogOut, RefreshCw, Settings2,
  ShieldCheck, Store, Users, Wallet, Plus, CheckCircle2, AlertCircle,
} from 'lucide-react';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import { signOutSession, subscribeToAuthSession, type AuthSession } from '../lib/firebase';
import {
  createRestaurantTenant, loadSuperAdminWorkspace, savePlatformSettings, saveTenantFeatureModules,
  saveRestaurantSubscription, setRestaurantMenuPublished, setRestaurantStatus,
  updateSupportTicket, type AdminWorkspaceData, type AdminRestaurant,
} from '../lib/firebase/superAdmin';
import type { PlatformSettings, RestaurantProfile, SupportTicket } from '../lib/firebase/types';
import { listRegistrationRequests, decideRegistration, type RestaurantRegistrationRequest } from '../lib/firebase/registration';

type Section = 'overview' | 'requests' | 'restaurants' | 'features' | 'subscriptions' | 'support' | 'settings';
const nav: Array<{ id: Section; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'requests', label: 'Restaurant Requests', icon: Users },
  { id: 'restaurants', label: 'Restaurants', icon: Store },
  { id: 'features', label: 'Restaurant Features', icon: ShieldCheck },
  { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
  { id: 'support', label: 'Support', icon: LifeBuoy },
  { id: 'settings', label: 'Global Settings', icon: Settings2 },
];
const blankSettings: Omit<PlatformSettings, 'id' | 'updatedAt'> = {
  allowSelfServiceOnboarding: false, requireManualRestaurantApproval: true,
  defaultCurrency: 'INR', supportEmail: 'support@aurevo.com',
};
const card = 'rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-[#D7E0E8] bg-white px-3 py-2.5 text-sm text-[#071D35] outline-none focus:border-[#00A58C] focus:ring-2 focus:ring-[#00A58C]/10';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#071D35] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#12395B] disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm font-medium text-[#071D35] hover:bg-[#F5F8FA] disabled:opacity-50';

export function SuperAdminDashboardPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [section, setSection] = useState<Section>('overview');
  const [data, setData] = useState<AdminWorkspaceData | null>(null);
  const [registrationRequests, setRegistrationRequests] = useState<RestaurantRegistrationRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [restaurantForm, setRestaurantForm] = useState({ id: '', slug: '', name: '', ownerUid: '', address: '', phone: '', description: '' });
  const [settings, setSettings] = useState(blankSettings);
  const [featureDrafts, setFeatureDrafts] = useState<Record<string, string[]>>({});
  const [subscriptionForm, setSubscriptionForm] = useState({ restaurantId: '', planId: 'starter' as 'starter' | 'growth' | 'enterprise', status: 'trialing' as 'trialing' | 'active' | 'past_due' | 'cancelled', price: '0' });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadSuperAdminWorkspace();
      setData(result);
      setFeatureDrafts(result.featureModules);
      setRegistrationRequests(await listRegistrationRequests());
      if (result.settings) setSettings({
        allowSelfServiceOnboarding: result.settings.allowSelfServiceOnboarding,
        requireManualRestaurantApproval: result.settings.requireManualRestaurantApproval,
        defaultCurrency: result.settings.defaultCurrency,
        supportEmail: result.settings.supportEmail,
      });
      setFeedback(null);
    } catch (error) {
      setFeedback({ ok: false, message: error instanceof Error ? error.message : 'Unable to load Firestore data.' });
    } finally { setLoading(false); }
  }, []);

  useEffect(() => subscribeToAuthSession((next) => {
    if (!next || next.role !== 'super_admin') {
      setSession(null); setChecking(false); navigate('/admin/login', { replace: true }); return;
    }
    setSession(next); setChecking(false);
  }), [navigate]);

  useEffect(() => { if (session) void refresh(); }, [session, refresh]);

  async function runAction(action: () => Promise<void>, success: string) {
    setSaving(true); setFeedback(null);
    try { await action(); await refresh(); setFeedback({ ok: true, message: success }); }
    catch (error) { setFeedback({ ok: false, message: error instanceof Error ? error.message : 'Operation failed.' }); }
    finally { setSaving(false); }
  }

  async function handleCreateRestaurant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(async () => {
      await createRestaurantTenant(restaurantForm);
      setRestaurantForm({ id: '', slug: '', name: '', ownerUid: '', address: '', phone: '', description: '' });
    }, 'Restaurant tenant created in pending approval state.');
  }

  async function handleSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(() => savePlatformSettings(settings), 'Global platform settings saved.');
  }

  async function handleSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(() => saveRestaurantSubscription({
      restaurantId: subscriptionForm.restaurantId, planId: subscriptionForm.planId,
      status: subscriptionForm.status, monthlyPriceMinor: Math.round(Number(subscriptionForm.price) * 100),
    }), 'Subscription record saved.');
  }

  async function handleSignOut() {
    await signOutSession(); navigate('/admin/login', { replace: true });
  }

  if (checking || !session) return <section className="min-h-[65vh] bg-[#F5F8FA] px-5 py-16"><div className={card + ' mx-auto max-w-3xl text-center'}><ShieldCheck className="mx-auto h-8 w-8 text-[#007E6B]" /><h1 className="mt-4 text-xl font-semibold text-[#071D35]">Verifying administrator access</h1><p className="mt-2 text-sm text-[#617488]">Checking the Firebase session and server-assigned role.</p></div></section>;

  const restaurants = data?.restaurants ?? [];
  const subscriptions = data?.subscriptions ?? [];
  const tickets = data?.tickets ?? [];
  const active = restaurants.filter((r) => r.status === 'active').length;
  const pending = restaurants.filter((r) => r.status === 'pending_approval').length;
  const monthlyRevenue = subscriptions.filter((s) => s.status === 'active').reduce((sum, s) => sum + s.monthlyPriceMinor, 0) / 100;

  const heading: Record<Section, string> = {
    overview: 'Platform Overview', requests: 'Restaurant Registration Requests', restaurants: 'Restaurant Directory', features: 'Restaurant Feature Controls',
    subscriptions: 'Subscriptions & Plans', support: 'Support Queue', settings: 'Global Settings',
  };

  return (
    <section className="min-h-screen bg-[#F5F8FA]">
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 lg:py-10">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex items-center gap-4"><AurevoLogo variant="full" size="sm" /><div className="hidden border-l border-[#E2E8F0] pl-4 sm:block"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#007E6B]">Central Control Plane</p><p className="text-sm font-semibold text-[#071D35]">Super Admin Console</p></div></div>
          <div className="flex items-center gap-3"><div className="hidden text-right sm:block"><p className="text-sm font-semibold text-[#071D35]">{session.email ?? 'Administrator'}</p><p className="text-xs text-[#007E6B]">Verified Super Admin</p></div><button onClick={() => void refresh()} className={secondary} disabled={loading}><RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')}/> Refresh</button><button onClick={handleSignOut} className={secondary}><LogOut className="h-4 w-4"/> Sign out</button></div>
        </header>

        <div className="mt-6 grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="h-fit rounded-2xl bg-[#071D35] p-4 text-white"><p className="px-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#71D9C7]">Navigation</p><nav className="mt-3 space-y-1">{nav.map((item) => <button key={item.id} onClick={() => { setSection(item.id); setFeedback(null); }} className={'flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm ' + (section === item.id ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10')}><item.icon className="h-4 w-4"/>{item.label}</button>)}</nav><div className="mt-6 rounded-xl border border-white/15 bg-white/5 p-4"><ShieldCheck className="h-5 w-5 text-[#71D9C7]"/><p className="mt-2 text-sm font-semibold">Access secured</p><p className="mt-1 text-xs leading-relaxed text-white/65">Authorization is enforced by Firebase custom claims and Firestore rules.</p></div></aside>

          <main className="min-w-0">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#007E6B]">Platform governance</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-[#071D35] sm:text-3xl">{heading[section]}</h1><p className="mt-2 text-sm text-[#617488]">Manage AUREVO restaurant technology operations.</p></div><span className="rounded-full border border-[#A7E5D8] bg-[#EAFBF6] px-3 py-2 text-xs font-semibold text-[#007E6B]">Secure session active</span></div>
            {feedback && <div role="status" className={'mb-5 flex items-start gap-2 rounded-xl border p-4 text-sm ' + (feedback.ok ? 'border-[#A7E5D8] bg-[#EAFBF6] text-[#075E50]' : 'border-red-200 bg-red-50 text-red-800')}>{feedback.ok ? <CheckCircle2 className="h-4 w-4 shrink-0"/> : <AlertCircle className="h-4 w-4 shrink-0"/>}{feedback.message}</div>}
            {loading && !data && <div className={card}>Loading live Firestore workspace…</div>}

            {section === 'overview' && <div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[{label:'Restaurant tenants',value:restaurants.length,icon:Store,note:'Registered tenant records'},{label:'Active restaurants',value:active,icon:Building2,note:'Approved and active'},{label:'Pending approvals',value:pending,icon:Users,note:'Require admin review'},{label:'Monthly recurring revenue',value:'₹'+monthlyRevenue.toLocaleString('en-IN'),icon:Wallet,note:'Active subscription records'}].map((item) => <article key={item.label} className={card}><div className="flex items-center justify-between"><p className="text-sm font-medium text-[#617488]">{item.label}</p><item.icon className="h-5 w-5 text-[#007E6B]"/></div><p className="mt-4 text-3xl font-bold text-[#071D35]">{item.value}</p><p className="mt-1 text-xs text-[#8A9AAA]">{item.note}</p></article>)}
              </div>
              <div className="mt-6 grid gap-4 md:grid-cols-2"><article className={card}><h2 className="font-semibold text-[#071D35]">Recent restaurants</h2>{restaurants.slice(0,5).map((r)=><div key={r.id} className="flex items-center justify-between gap-3 border-b border-[#EEF2F5] py-3 last:border-0"><div><p className="text-sm font-medium text-[#071D35]">{r.name}</p><p className="text-xs text-[#7B8B99]">/{r.slug}</p></div><StatusPill status={r.status}/></div>)}{restaurants.length===0&&<p className="mt-3 text-sm text-[#7B8B99]">No restaurant tenants found yet.</p>}</article><article className={card}><h2 className="font-semibold text-[#071D35]">Operational snapshot</h2><div className="mt-3 space-y-3 text-sm text-[#526579]"><p>Subscriptions: <strong>{subscriptions.length}</strong></p><p>Open support tickets: <strong>{tickets.filter(t=>t.status!=='resolved').length}</strong></p><p>Configured global settings: <strong>{data?.settings?'Yes':'Not yet'}</strong></p></div><button className={primary+' mt-5'} onClick={()=>setSection('restaurants')}>Manage restaurants</button></article></div>
            </div>}

            {section === 'requests' && <div className={card}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-[#071D35]">Registration inbox</h2><p className="mt-1 text-xs text-[#718294]">Only approved requests create tenant IDs, slugs and owner claims.</p></div><span className="text-xs text-[#007E6B]">{registrationRequests.filter(r=>r.status==='pending_review').length} awaiting review</span></div>{registrationRequests.length===0?<p className="py-8 text-sm text-[#718294]">No registration requests found.</p>:registrationRequests.map(r=><article key={r.id} className="border-t border-[#EEF2F5] py-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[#071D35]">{r.restaurantName}</h3><p className="mt-1 text-xs text-[#617488]">Owner: {r.ownerName} · {r.email} · {r.phone}</p><p className="mt-1 text-sm text-[#526579]">{r.address}</p>{r.gstin&&<p className="mt-1 text-xs text-[#617488]">GSTIN: {r.gstin} · {r.legalBusinessName||''}</p>}{r.description&&<p className="mt-2 text-sm text-[#617488]">{r.description}</p>}</div><StatusPill status={r.status==='approved'?'active':r.status==='rejected'?'suspended':'pending_approval'}/></div>{r.status==='pending_review'&&<div className="mt-3 flex flex-wrap gap-2"><button className={primary} disabled={saving} onClick={()=>void runAction(()=>decideRegistration(r.id,'approve'),'Request approved. Tenant and owner access provisioned.')}>Approve & create tenant</button><button className={secondary} disabled={saving} onClick={()=>void runAction(()=>decideRegistration(r.id,'reject','Does not meet onboarding requirements.'),'Registration request rejected.')}>Reject</button></div>}{r.status==='approved'&&<p className="mt-2 text-xs text-[#007E6B]">Tenant: {r.restaurantId} · Public URL: /menu/{r.restaurantSlug}</p>}</article>)}</div>}
            {section === 'restaurants' && <div className="space-y-5">
              {false && <form onSubmit={handleCreateRestaurant} className={card}><div className="mb-4 flex items-center gap-2"><Plus className="h-5 w-5 text-[#007E6B]"/><h2 className="font-semibold text-[#071D35]">Register restaurant tenant</h2></div><div className="grid gap-3 sm:grid-cols-2"><Field label="Restaurant name" value={restaurantForm.name} onChange={v=>setRestaurantForm(p=>({...p,name:v}))} required/><Field label="Restaurant ID (unique)" value={restaurantForm.id} onChange={v=>setRestaurantForm(p=>({...p,id:v}))} required/><Field label="Public URL slug" value={restaurantForm.slug} onChange={v=>setRestaurantForm(p=>({...p,slug:v}))} required/><Field label="Existing Firebase Owner UID" value={restaurantForm.ownerUid} onChange={v=>setRestaurantForm(p=>({...p,ownerUid:v}))} required/><Field label="Phone" value={restaurantForm.phone} onChange={v=>setRestaurantForm(p=>({...p,phone:v}))}/><Field label="Address" value={restaurantForm.address} onChange={v=>setRestaurantForm(p=>({...p,address:v}))}/></div><label className="mt-3 block text-xs font-semibold text-[#526579]">Description<textarea className={input} rows={2} value={restaurantForm.description} onChange={e=>setRestaurantForm(p=>({...p,description:e.target.value}))}/></label><p className="my-3 text-xs leading-relaxed text-[#8A6A28]">New tenants are created as Pending Approval with menu publication off. This form requires an existing Firebase Auth UID; owner account creation and server-side role assignment must be handled by a trusted Admin SDK workflow.</p><button className={primary} disabled={saving}>{saving?'Saving…':'Create pending tenant'}</button></form>}
              <div className={card}><h2 className="mb-3 font-semibold text-[#071D35]">Restaurant directory ({restaurants.length})</h2><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b border-[#E2E8F0] text-xs text-[#718294]"><th className="p-3">Restaurant</th><th className="p-3">Owner UID</th><th className="p-3">Status</th><th className="p-3">Menu</th><th className="p-3">Actions</th></tr></thead><tbody>{restaurants.map(r=><tr key={r.id} className="border-b border-[#EEF2F5]"><td className="p-3"><strong className="text-[#071D35]">{r.name}</strong><p className="text-xs text-[#7B8B99]">/{r.slug} · {r.id}</p></td><td className="p-3 font-mono text-xs">{r.ownerUid}</td><td className="p-3"><StatusPill status={r.status}/></td><td className="p-3">{r.menuPublished?'Published':'Hidden'}</td><td className="p-3"><div className="flex flex-wrap gap-2">{r.status!=='active'&&<button className={secondary} disabled={saving} onClick={()=>void runAction(()=>setRestaurantStatus(r,'active'),'Restaurant approved and activated.')}>Approve</button>}{r.status!=='suspended'&&<button className={secondary} disabled={saving} onClick={()=>void runAction(()=>setRestaurantStatus(r,'suspended'),'Restaurant suspended.')}>Suspend</button>}{r.status==='suspended'&&<button className={secondary} disabled={saving} onClick={()=>void runAction(()=>setRestaurantStatus(r,'pending_approval'),'Restaurant returned to pending review.')}>Reopen</button>}<button className={secondary} disabled={saving||r.status!=='active'} onClick={()=>void runAction(()=>setRestaurantMenuPublished(r,!r.menuPublished),r.menuPublished?'Menu unpublished.':'Menu published.')}>{r.menuPublished?'Unpublish':'Publish menu'}</button></div></td></tr>)}</tbody></table></div>{restaurants.length===0&&<p className="py-6 text-sm text-[#7B8B99]">No tenant records yet. Create the first pending tenant above.</p>}</div>
            </div>}

            {section === 'features' && <div className="space-y-4">
              <div className={card}><h2 className="font-semibold text-[#071D35]">Tenant feature configuration</h2><p className="mt-1 text-sm text-[#617488]">Enable optional operational modules per restaurant. Disabling a module hides its workspace but preserves its historical records.</p></div>
              {restaurants.map(r => {
                const enabled = featureDrafts[r.id] ?? [];
                const modules = [
                  { id: 'daily_snacks', name: 'Daily Snacks Production & Returns' },
                  { id: 'packaged_inventory', name: 'Packaged Products & Barcode Inventory' },
                  { id: 'expiry_batches', name: 'Expiry & Batch Management' },
                ];
                return <article key={r.id} className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-[#071D35]">{r.name}</h3><p className="text-xs text-[#718294]">{r.id} · /{r.slug}</p></div><StatusPill status={r.status}/></div>
                  <div className="mt-4 grid gap-2 sm:grid-cols-3">{modules.map(m=><label key={m.id} className="flex items-start gap-2 rounded-lg border border-[#E2E8F0] p-3 text-sm"><input type="checkbox" className="mt-1" checked={enabled.includes(m.id)} onChange={e=>setFeatureDrafts(current=>({...current,[r.id]:e.target.checked?[...enabled,m.id]:enabled.filter(id=>id!==m.id)}))}/><span>{m.name}</span></label>)}</div>
                  <div className="mt-3 flex items-center justify-between gap-3"><p className="text-xs text-[#718294]">{enabled.length} of 3 optional modules enabled</p><button className={primary} disabled={saving} onClick={()=>void runAction(()=>saveTenantFeatureModules(r.id,enabled),'Feature settings updated for '+r.name+'.')}>Save tenant features</button></div>
                </article>;
              })}
              {restaurants.length===0&&<div className={card}>No restaurant tenants are available.</div>}
            </div>}
            {section === 'subscriptions' && <div className="space-y-5"><form onSubmit={handleSubscription} className={card}><h2 className="mb-4 font-semibold text-[#071D35]">Assign or update subscription</h2><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-[#526579]">Restaurant<select className={input} required value={subscriptionForm.restaurantId} onChange={e=>setSubscriptionForm(p=>({...p,restaurantId:e.target.value}))}><option value="">Select restaurant</option>{restaurants.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label><label className="text-xs font-semibold text-[#526579]">Plan<select className={input} value={subscriptionForm.planId} onChange={e=>setSubscriptionForm(p=>({...p,planId:e.target.value as typeof p.planId}))}><option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option></select></label><label className="text-xs font-semibold text-[#526579]">Status<select className={input} value={subscriptionForm.status} onChange={e=>setSubscriptionForm(p=>({...p,status:e.target.value as typeof p.status}))}><option value="trialing">Trialing</option><option value="active">Active</option><option value="past_due">Past due</option><option value="cancelled">Cancelled</option></select></label><Field label="Monthly price (INR)" value={subscriptionForm.price} onChange={v=>setSubscriptionForm(p=>({...p,price:v}))} required type="number"/></div><button className={primary+' mt-4'} disabled={saving||restaurants.length===0}>Save subscription</button></form><div className={card}><h2 className="mb-3 font-semibold text-[#071D35]">Current subscriptions</h2>{subscriptions.map(s=><div key={s.restaurantId} className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F5] py-3"><div><p className="text-sm font-semibold text-[#071D35]">{restaurants.find(r=>r.id===s.restaurantId)?.name??s.restaurantId}</p><p className="text-xs text-[#718294]">{s.planId} · {s.status}</p></div><strong className="text-sm text-[#071D35]">₹{(s.monthlyPriceMinor/100).toLocaleString('en-IN')}/mo</strong></div>)}{subscriptions.length===0&&<p className="text-sm text-[#7B8B99]">No subscription records yet.</p>}</div></div>}

            {section === 'support' && <div className={card}><h2 className="mb-3 font-semibold text-[#071D35]">Support tickets ({tickets.length})</h2>{tickets.map(t=><TicketRow key={t.id} ticket={t} saving={saving} onSave={(status,priority)=>void runAction(()=>updateSupportTicket(t.id,status,priority),'Support ticket updated.')}/>)}{tickets.length===0&&<p className="text-sm text-[#7B8B99]">No support tickets found.</p>}</div>}

            {section === 'settings' && <form onSubmit={handleSettings} className={card}><h2 className="mb-4 font-semibold text-[#071D35]">Platform-wide defaults</h2><label className="mb-4 flex items-center gap-3 text-sm text-[#34495E]"><input type="checkbox" checked={settings.allowSelfServiceOnboarding} onChange={e=>setSettings(p=>({...p,allowSelfServiceOnboarding:e.target.checked}))}/> Allow self-service restaurant onboarding</label><label className="mb-4 flex items-center gap-3 text-sm text-[#34495E]"><input type="checkbox" checked={settings.requireManualRestaurantApproval} onChange={e=>setSettings(p=>({...p,requireManualRestaurantApproval:e.target.checked}))}/> Require manual restaurant approval</label><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-[#526579]">Default currency<select className={input} value={settings.defaultCurrency} onChange={e=>setSettings(p=>({...p,defaultCurrency:e.target.value}))}><option value="INR">INR — Indian Rupee</option><option value="USD">USD — US Dollar</option><option value="AED">AED — UAE Dirham</option></select></label><Field label="Support email" type="email" value={settings.supportEmail} onChange={v=>setSettings(p=>({...p,supportEmail:v}))} required/></div><button className={primary+' mt-5'} disabled={saving}>{saving?'Saving…':'Save global settings'}</button></form>}
          </main>
        </div>
      </div>
    </section>
  );
}

function Field({label,value,onChange,required=false,type='text'}:{label:string;value:string;onChange:(value:string)=>void;required?:boolean;type?:string}) {
  return <label className="block text-xs font-semibold text-[#526579]">{label}<input className={input} type={type} value={value} required={required} onChange={e=>onChange(e.target.value)}/></label>;
}
function StatusPill({status}:{status:RestaurantProfile['status']}) {
  const cls=status==='active'?'bg-emerald-50 text-emerald-700':status==='suspended'?'bg-red-50 text-red-700':'bg-amber-50 text-amber-700';
  return <span className={'rounded-full px-2.5 py-1 text-xs font-semibold '+cls}>{status.replace('_',' ')}</span>;
}
function TicketRow({ticket,saving,onSave}:{ticket:SupportTicket;saving:boolean;onSave:(status:SupportTicket['status'],priority:SupportTicket['priority'])=>void}) {
  const [status,setStatus]=useState(ticket.status); const [priority,setPriority]=useState(ticket.priority);
  return <div className="grid gap-3 border-b border-[#EEF2F5] py-4 sm:grid-cols-[1fr_150px_130px_auto] sm:items-center"><div><p className="text-sm font-semibold text-[#071D35]">{ticket.subject}</p><p className="text-xs text-[#718294]">Restaurant: {ticket.restaurantId} · Ticket: {ticket.id}</p></div><select className={input+' mt-0'} value={status} onChange={e=>setStatus(e.target.value as typeof status)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select><select className={input+' mt-0'} value={priority} onChange={e=>setPriority(e.target.value as typeof priority)}><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select><button className={secondary} disabled={saving} onClick={()=>onSave(status,priority)}>Update</button></div>;
}

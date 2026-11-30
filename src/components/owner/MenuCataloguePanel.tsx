import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { deleteOwnerCategory, deleteOwnerMenuItem, loadOwnerWorkspace, loadPackagedProducts, saveOwnerCategory, saveOwnerMenuItem, type PackagedProductRecord } from '../../lib/firebase/owner';
import type { MenuCategory, MenuItem } from '../../lib/firebase/types';
import type { OwnerWorkspace } from '../../lib/firebase/owner';

interface Props {
  data: OwnerWorkspace;
  restaurantId: string;
  onRefresh: () => Promise<void>;
}

type CategoryDraft = { id?: string; name: string; description: string; sortOrder: string; isVisible: boolean };
type ItemDraft = { id?: string; categoryId: string; name: string; description: string; price: string; purchaseCost: string; imageUrl: string; isAvailable: boolean; isPublished: boolean; dietaryTags: string; sortOrder: string; packagedProductId: string; packagedStockPerMenuUnit: string };

const inputClass = 'w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm';
const buttonClass = 'rounded-lg bg-[#071D35] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50';
const emptyCategory = (): CategoryDraft => ({ name: '', description: '', sortOrder: '0', isVisible: true });
const emptyItem = (categoryId = ''): ItemDraft => ({ categoryId, name: '', description: '', price: '', purchaseCost: '', imageUrl: '', isAvailable: true, isPublished: true, dietaryTags: '', sortOrder: '0', packagedProductId: '', packagedStockPerMenuUnit: '1' });
const money = (minor: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100);

export function MenuCataloguePanel({ data, restaurantId, onRefresh }: Props) {
  const [categoryDraft, setCategoryDraft] = useState<CategoryDraft>(emptyCategory());
  const [itemDraft, setItemDraft] = useState<ItemDraft>(emptyItem());
  const [editingCategory, setEditingCategory] = useState(false);
  const [editingItem, setEditingItem] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [packagedProducts, setPackagedProducts] = useState<PackagedProductRecord[]>([]);
  useEffect(() => { let active = true; loadPackagedProducts(restaurantId).then(rows => { if (active) setPackagedProducts(rows); }).catch(() => { if (active) setPackagedProducts([]); }); return () => { active = false; }; }, [restaurantId]);

  const categoryById = useMemo(() => new Map(data.categories.map(category => [category.id, category])), [data.categories]);

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true); setMessage(''); setError(false);
    try {
      await action();
      await onRefresh();
      setMessage(success);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'The operation failed. Check your access and try again.');
    } finally { setBusy(false); }
  }

  async function submitCategory(event: FormEvent) {
    event.preventDefault();
    const sortOrder = Number(categoryDraft.sortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000) { setError(true); setMessage('Sort order must be a whole number from 0 to 10000.'); return; }
    const existing = categoryDraft.id ? data.categories.find(category => category.id === categoryDraft.id) : undefined;
    await run(async () => {
      await saveOwnerCategory(restaurantId, { ...categoryDraft, sortOrder });
      if (existing && existing.isVisible !== categoryDraft.isVisible) {
        const linked = data.items.filter(item => item.categoryId === existing.id);
        for (const item of linked) {
          await saveOwnerMenuItem(restaurantId, {
            id: item.id, categoryId: item.categoryId, name: item.name, description: item.description,
            price: item.priceMinor / 100, purchaseCost: item.purchaseCostMinor == null ? null : item.purchaseCostMinor / 100, currency: item.currency, imageUrl: item.imageUrl ?? '',
            isAvailable: item.isAvailable, isPublished: item.isPublished,
            categoryVisible: categoryDraft.isVisible, dietaryTags: item.dietaryTags,
            sortOrder: item.sortOrder, packagedProductId: item.packagedProductId, packagedStockPerMenuUnit: item.packagedStockPerMenuUnit ?? 1,
          });
        }
      }
    }, existing ? 'Category updated.' : 'Category created.');
    setCategoryDraft(emptyCategory()); setEditingCategory(false);
  }

  async function submitItem(event: FormEvent) {
    event.preventDefault();
    const selected = categoryById.get(itemDraft.categoryId);
    if (!selected) { setError(true); setMessage('Select an existing category first.'); return; }
    const price = Number(itemDraft.price);
    const purchaseCost = itemDraft.purchaseCost.trim() === '' ? null : Number(itemDraft.purchaseCost);
    const sortOrder = Number(itemDraft.sortOrder);
    if (!Number.isFinite(price) || price < 0 || price > 1000000) { setError(true); setMessage('Enter a valid item price.'); return; }
    if (purchaseCost !== null && (!Number.isFinite(purchaseCost) || purchaseCost < 0 || purchaseCost > 1000000)) { setError(true); setMessage('Enter a valid non-negative purchase cost, or leave it blank if unknown.'); return; }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000) { setError(true); setMessage('Sort order must be a whole number from 0 to 10000.'); return; }
    const tags = itemDraft.dietaryTags.split(',').map(tag => tag.trim()).filter(Boolean);
    if (tags.length > 10 || tags.some(tag => tag.length > 32)) { setError(true); setMessage('Use up to 10 dietary tags, each no longer than 32 characters.'); return; }
    await run(() => saveOwnerMenuItem(restaurantId, {
      ...itemDraft, price, purchaseCost, currency: data.restaurant.currency, categoryVisible: selected.isVisible,
      dietaryTags: tags, sortOrder, packagedProductId: itemDraft.packagedProductId || null, packagedStockPerMenuUnit: Number(itemDraft.packagedStockPerMenuUnit || 1),
    }), editingItem ? 'Menu item updated.' : 'Menu item created.');
    setItemDraft(emptyItem()); setEditingItem(false);
  }

  function startEditCategory(category: MenuCategory) {
    setCategoryDraft({ id: category.id, name: category.name, description: category.description, sortOrder: String(category.sortOrder), isVisible: category.isVisible });
    setEditingCategory(true);
    setMessage('');
  }

  function startEditItem(item: MenuItem) {
    setItemDraft({ id: item.id, categoryId: item.categoryId, name: item.name, description: item.description, price: String(item.priceMinor / 100), purchaseCost: item.purchaseCostMinor == null ? '' : String(item.purchaseCostMinor / 100), imageUrl: item.imageUrl ?? '', isAvailable: item.isAvailable, isPublished: item.isPublished, dietaryTags: item.dietaryTags.join(', '), sortOrder: String(item.sortOrder), packagedProductId: item.packagedProductId || '', packagedStockPerMenuUnit: String(item.packagedStockPerMenuUnit || 1) });
    setEditingItem(true);
    setMessage('');
  }

  async function importBulk(event: FormEvent) {
    event.preventDefault();
    let rows: unknown;
    try { rows = JSON.parse(bulkText); } catch { setError(true); setMessage('Bulk import must be valid JSON: an array of category, name and price records.'); return; }
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) { setError(true); setMessage('Provide a JSON array containing 1–500 menu items.'); return; }
    let importSummary = '';
    await run(async () => {
      const categoryMap = new Map(data.categories.map(category => [category.name.trim().toLowerCase(), category]));
      const duplicateKeys = new Set(data.items.map(item => item.categoryId + '|' + item.name.trim().toLowerCase()));
      let added = 0; let skipped = 0; let nextSort = data.items.length;
      for (let index = 0; index < rows.length; index++) {
        const row = rows[index] as Record<string, unknown>;
        const categoryName = typeof row?.category === 'string' ? row.category.trim() : '';
        const name = typeof row?.name === 'string' ? row.name.trim() : '';
        const price = Number(row?.price);
        const rawCost = row?.purchaseCost ?? row?.purchaseRate ?? row?.cost;
        const purchaseCost = rawCost === undefined || rawCost === null || rawCost === '' ? null : Number(rawCost);
        const description = typeof row?.description === 'string' ? row.description.trim() : '';
        if (!categoryName || categoryName.length > 80 || !name || name.length > 120 || description.length > 800 || !Number.isFinite(price) || price < 0 || price > 1000000 || (purchaseCost !== null && (!Number.isFinite(purchaseCost) || purchaseCost < 0 || purchaseCost > 1000000))) throw new Error('Invalid row ' + (index + 1) + ': category (max 80 chars), item name (max 120 chars), description (max 800 chars), a valid selling price and an optional valid purchase cost are required.');
        let category = categoryMap.get(categoryName.toLowerCase());
        if (!category) {
          await saveOwnerCategory(restaurantId, { name: categoryName, description: '', sortOrder: categoryMap.size, isVisible: true });
          const refreshed = await loadOwnerWorkspace(restaurantId);
          category = refreshed.categories.find(candidate => candidate.name.trim().toLowerCase() === categoryName.toLowerCase());
          if (!category) throw new Error('Category "' + categoryName + '" was created but could not be reloaded.');
          categoryMap.set(categoryName.toLowerCase(), category);
        }
        const duplicateKey = category.id + '|' + name.toLowerCase();
        if (duplicateKeys.has(duplicateKey)) { skipped++; continue; }
        await saveOwnerMenuItem(restaurantId, {
          categoryId: category.id, name, description, price, purchaseCost, currency: data.restaurant.currency,
          imageUrl: '', isAvailable: true, isPublished: true, categoryVisible: true,
          dietaryTags: [], sortOrder: nextSort++,
        });
        duplicateKeys.add(duplicateKey); added++;
      }
      importSummary = 'Bulk import complete: ' + added + ' added, ' + skipped + ' duplicates skipped.';
    }, 'Bulk import completed.');
    setBulkText('');
    setMessage(importSummary || 'Bulk import completed.');
  }

  return <div className="space-y-4">
    {message && <div role="status" className={error ? 'rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800' : 'rounded-lg border border-[#B7E4D6] bg-[#EFFAF6] p-3 text-sm text-[#075E4F]'}>{message}</div>}
    <div className="grid gap-4 lg:grid-cols-2">
      <form onSubmit={submitCategory} className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-[#071D35]">{editingCategory ? 'Edit category' : 'Add category'}</h2>{editingCategory && <button type="button" className="text-xs underline" onClick={() => { setCategoryDraft(emptyCategory()); setEditingCategory(false); }}>Cancel edit</button>}</div>
        <input required maxLength={80} className={inputClass} placeholder="Category name" value={categoryDraft.name} onChange={event => setCategoryDraft(draft => ({ ...draft, name: event.target.value }))} />
        <textarea maxLength={400} rows={2} className={inputClass} placeholder="Description (optional)" value={categoryDraft.description} onChange={event => setCategoryDraft(draft => ({ ...draft, description: event.target.value }))} />
        <input type="number" min="0" max="10000" step="1" className={inputClass} aria-label="Category sort order" placeholder="Display order" value={categoryDraft.sortOrder} onChange={event => setCategoryDraft(draft => ({ ...draft, sortOrder: event.target.value }))} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={categoryDraft.isVisible} onChange={event => setCategoryDraft(draft => ({ ...draft, isVisible: event.target.checked }))} />Visible on customer menu</label>
        <button className={buttonClass} disabled={busy}>{editingCategory ? 'Save category changes' : 'Create category'}</button>
      </form>

      <form onSubmit={submitItem} className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-[#071D35]">{editingItem ? 'Edit menu item' : 'Add menu item'}</h2>{editingItem && <button type="button" className="text-xs underline" onClick={() => { setItemDraft(emptyItem()); setEditingItem(false); }}>Cancel edit</button>}</div>
        <select required className={inputClass} value={itemDraft.categoryId} onChange={event => setItemDraft(draft => ({ ...draft, categoryId: event.target.value }))}><option value="">Select category</option>{data.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
        <input required maxLength={120} className={inputClass} placeholder="Item name" value={itemDraft.name} onChange={event => setItemDraft(draft => ({ ...draft, name: event.target.value }))} />
        <textarea maxLength={800} rows={2} className={inputClass} placeholder="Description (optional)" value={itemDraft.description} onChange={event => setItemDraft(draft => ({ ...draft, description: event.target.value }))} />
        <input required type="number" min="0" max="1000000" step="0.01" className={inputClass} placeholder="Selling price (menu rate) in INR" value={itemDraft.price} onChange={event => setItemDraft(draft => ({ ...draft, price: event.target.value }))} />
        <input type="number" min="0" max="1000000" step="0.01" className={inputClass} placeholder="Purchase cost in INR (optional)" value={itemDraft.purchaseCost} onChange={event => setItemDraft(draft => ({ ...draft, purchaseCost: event.target.value }))} />
        <label className="block text-xs">Packaged stock link (optional)<select className={inputClass+' mt-1'} value={itemDraft.packagedProductId} onChange={event => setItemDraft(draft => ({ ...draft, packagedProductId: event.target.value }))}><option value="">No packaged stock deduction</option>{packagedProducts.map(product => <option key={product.id} value={product.id}>{product.name} · Stock {product.stockQty}</option>)}</select></label>
        {itemDraft.packagedProductId && <label className="block text-xs">Packaged units used per menu quantity<input type="number" min="1" max="99" step="1" className={inputClass+' mt-1'} value={itemDraft.packagedStockPerMenuUnit} onChange={event => setItemDraft(draft => ({ ...draft, packagedStockPerMenuUnit: event.target.value }))}/></label>}
        <input type="url" className={inputClass} placeholder="Image URL (optional, HTTPS)" value={itemDraft.imageUrl} onChange={event => setItemDraft(draft => ({ ...draft, imageUrl: event.target.value }))} />
        <input className={inputClass} placeholder="Dietary tags, comma separated" value={itemDraft.dietaryTags} onChange={event => setItemDraft(draft => ({ ...draft, dietaryTags: event.target.value }))} />
        <input type="number" min="0" max="10000" step="1" className={inputClass} placeholder="Display order" value={itemDraft.sortOrder} onChange={event => setItemDraft(draft => ({ ...draft, sortOrder: event.target.value }))} />
        <div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={itemDraft.isAvailable} onChange={event => setItemDraft(draft => ({ ...draft, isAvailable: event.target.checked }))} />Available</label><label className="flex items-center gap-2"><input type="checkbox" checked={itemDraft.isPublished} onChange={event => setItemDraft(draft => ({ ...draft, isPublished: event.target.checked }))} />Published</label></div>
        <button className={buttonClass} disabled={busy || !data.categories.length}>{editingItem ? 'Save item changes' : 'Create menu item'}</button>
      </form>
    </div>

    <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
      <h2 className="mb-3 font-semibold text-[#071D35]">Current catalogue</h2>
      {data.categories.length === 0 ? <p className="text-sm text-[#617488]">No categories yet. Create your first category above.</p> : data.categories.map(category => {
        const linkedItems = data.items.filter(item => item.categoryId === category.id);
        return <div key={category.id} className="border-b border-[#E2E8F0] py-3 last:border-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><strong className="text-sm text-[#071D35]">{category.name}</strong><p className="text-xs text-[#617488]">{linkedItems.length} items · {category.isVisible ? 'Visible' : 'Hidden'} · Order {category.sortOrder}</p></div>
            <div className="flex flex-wrap gap-3"><button className="text-xs font-medium text-[#007E6B] underline" onClick={() => startEditCategory(category)}>Edit</button><button disabled={busy} className="text-xs font-medium text-[#007E6B] underline" onClick={() => void run(async () => {
              await saveOwnerCategory(restaurantId, { id: category.id, name: category.name, description: category.description, sortOrder: category.sortOrder, isVisible: !category.isVisible });
              for (const item of linkedItems) await saveOwnerMenuItem(restaurantId, { id: item.id, categoryId: item.categoryId, name: item.name, description: item.description, price: item.priceMinor / 100, purchaseCost: item.purchaseCostMinor == null ? null : item.purchaseCostMinor / 100, currency: item.currency, imageUrl: item.imageUrl ?? '', isAvailable: item.isAvailable, isPublished: item.isPublished, categoryVisible: !category.isVisible, dietaryTags: item.dietaryTags, sortOrder: item.sortOrder, packagedProductId: item.packagedProductId, packagedStockPerMenuUnit: item.packagedStockPerMenuUnit ?? 1 });
            }, category.isVisible ? 'Category hidden from customer menu.' : 'Category published to customer menu.')}>{category.isVisible ? 'Hide' : 'Show'}</button><button disabled={busy || linkedItems.length > 0} title={linkedItems.length ? 'Move or delete the category items first.' : 'Delete empty category'} className="text-xs text-red-700 underline disabled:opacity-40" onClick={() => { if (linkedItems.length) return; if (window.confirm('Delete category “' + category.name + '”?')) void run(() => deleteOwnerCategory(restaurantId, category.id), 'Category deleted.'); }}>Delete</button></div>
          </div>
          {linkedItems.map(item => <div key={item.id} className="ml-3 mt-2 flex flex-wrap items-center justify-between gap-2 border-l-2 border-[#DCE7EF] py-1 pl-3">
            <div><p className="text-sm text-[#071D35]">{item.name} · {money(item.priceMinor, item.currency)}</p><p className="text-xs text-[#617488]">{item.isPublished ? 'Published' : 'Draft'} · {item.isAvailable ? 'Available' : 'Unavailable'}</p></div>
            <div className="flex gap-3"><button className="text-xs text-[#007E6B] underline" onClick={() => startEditItem(item)}>Edit</button><button disabled={busy} className="text-xs text-red-700 underline" onClick={() => { if (window.confirm('Delete menu item “' + item.name + '”?')) void run(() => deleteOwnerMenuItem(restaurantId, item.id), 'Menu item deleted.'); }}>Delete</button></div>
          </div>)}
        </div>;
      })}
    </section>

    <form onSubmit={importBulk} className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-3">
      <h2 className="font-semibold text-[#071D35]">Bulk menu import</h2>
      <p className="text-xs text-[#617488]">Paste a JSON array. Required fields: category, name, price. Optional: purchaseCost (or purchaseRate), description. Purchase cost may be left blank if unknown. Missing categories are created first; duplicate item names within a category are skipped. New items are set Available and Published.</p>
      <textarea required rows={7} className={inputClass + ' font-mono text-xs'} placeholder={'[\n  { "category": "Burgers", "name": "Classic Burger", "price": 120, "purchaseCost": 80 },\n  { "category": "Wraps", "name": "Chicken Wrap", "price": 180, "description": "" }\n]'} value={bulkText} onChange={event => setBulkText(event.target.value)} />
      <button className={buttonClass} disabled={busy || !bulkText.trim()}>Import menu items</button>
    </form>
  </div>;
}

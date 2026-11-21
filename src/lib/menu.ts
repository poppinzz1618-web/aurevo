import type { MenuCategory, MenuItem } from './firebase/types';

export interface GroupedMenuSection {
  category: MenuCategory;
  items: MenuItem[];
}

/**
 * Formats an integer minor-unit monetary value (e.g. cents, paise) into a
 * localized currency display string without floating-point rounding bugs.
 */
export function formatMoneyMinor(
  amountMinor: number,
  currencyCode = 'USD'
): string {
  const safeMinor = Number.isFinite(amountMinor) ? Math.trunc(amountMinor) : 0;
  const normalizedCurrency =
    typeof currencyCode === 'string' && /^[A-Z]{3}$/.test(currencyCode.trim())
      ? currencyCode.trim()
      : 'USD';

  try {
    const baseFormatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: normalizedCurrency,
    });
    const fractionDigits =
      baseFormatter.resolvedOptions().maximumFractionDigits ?? 2;
    const divisor = Math.pow(10, fractionDigits);
    return baseFormatter.format(safeMinor / divisor);
  } catch {
    return `${normalizedCurrency} ${(safeMinor / 100).toFixed(2)}`;
  }
}

/**
 * Groups menu items under their visible categories while preserving exact
 * Firestore `sortOrder` ordering for both categories and dishes.
 */
export function groupMenuItemsByCategory(
  categories: MenuCategory[],
  items: MenuItem[]
): GroupedMenuSection[] {
  const sortedCategories = [...categories].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const itemsByCategory = new Map<string, MenuItem[]>();

  for (const item of items) {
    if (!item.isPublished || !item.categoryVisible) continue;
    const list = itemsByCategory.get(item.categoryId) ?? [];
    list.push(item);
    itemsByCategory.set(item.categoryId, list);
  }

  const sections: GroupedMenuSection[] = [];
  for (const category of sortedCategories) {
    if (!category.isVisible) continue;
    const categoryItems = itemsByCategory.get(category.id) ?? [];
    if (categoryItems.length === 0) continue;

    sections.push({
      category,
      items: [...categoryItems].sort((a, b) => a.sortOrder - b.sortOrder),
    });
  }

  return sections;
}

/**
 * Filters grouped menu sections cleanly by live search query.
 */
export function filterGroupedMenuSections(
  sections: GroupedMenuSection[],
  rawQuery: string
): GroupedMenuSection[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return sections;

  const filtered: GroupedMenuSection[] = [];
  for (const section of sections) {
    const categoryMatches = section.category.name.toLowerCase().includes(q);
    const matchingItems = categoryMatches
      ? section.items
      : section.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.dietaryTags.some((tag) => tag.toLowerCase().includes(q))
        );

    if (matchingItems.length > 0) {
      filtered.push({
        category: section.category,
        items: matchingItems,
      });
    }
  }

  return filtered;
}

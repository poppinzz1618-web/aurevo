export interface BeverageStockBatch {
  batchId: string;
  receivedAt: string;
  receivedQuantity: number;
  remainingQuantity: number;
  unitCostMinor: number;
}
export interface FifoAllocation {
  batchId: string;
  quantity: number;
  unitCostMinor: number;
}
export function allocateFifo(
  batches: BeverageStockBatch[],
  requestedQuantity: number,
): { batches: BeverageStockBatch[]; allocations: FifoAllocation[]; totalCostMinor: number } {
  if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1) throw new Error('Requested stock quantity must be a positive whole number.');
  const ordered = [...batches].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.batchId.localeCompare(b.batchId));
  const available = ordered.reduce((sum, batch) => sum + Math.max(0, batch.remainingQuantity), 0);
  if (available < requestedQuantity) throw new Error('Insufficient beverage stock. Available: ' + available + '.');
  let remaining = requestedQuantity;
  let totalCostMinor = 0;
  const allocations: FifoAllocation[] = [];
  const next = ordered.map(batch => {
    if (!remaining || batch.remainingQuantity <= 0) return { ...batch };
    const quantity = Math.min(remaining, batch.remainingQuantity);
    remaining -= quantity;
    totalCostMinor += quantity * batch.unitCostMinor;
    allocations.push({ batchId: batch.batchId, quantity, unitCostMinor: batch.unitCostMinor });
    return { ...batch, remainingQuantity: batch.remainingQuantity - quantity };
  });
  return { batches: next, allocations, totalCostMinor };
}
export function restoreFifoAllocations(
  batches: BeverageStockBatch[],
  allocations: FifoAllocation[],
  quantityToRestore: number,
): BeverageStockBatch[] {
  if (!Number.isInteger(quantityToRestore) || quantityToRestore < 0) throw new Error('Restore quantity must be a non-negative whole number.');
  let remaining = quantityToRestore;
  const next = batches.map(batch => ({ ...batch }));
  for (const allocation of [...allocations].reverse()) {
    if (!remaining) break;
    const restore = Math.min(remaining, allocation.quantity);
    const batch = next.find(entry => entry.batchId === allocation.batchId);
    if (!batch) throw new Error('Original stock batch ' + allocation.batchId + ' is missing; manual reconciliation is required.');
    batch.remainingQuantity += restore;
    remaining -= restore;
  }
  if (remaining) throw new Error('Original FIFO allocations do not cover the requested restoration.');
  return next;
}

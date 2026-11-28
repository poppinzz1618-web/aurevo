import { describe, expect, it } from 'vitest';
import { allocateFifo, restoreFifoAllocations } from '../src/lib/inventory/fifo';
describe('beverage FIFO inventory costing', () => {
  it('consumes the oldest purchase batch first and preserves later batch cost', () => {
    const batches = [
      { batchId: 'b1', receivedAt: '2026-01-01T00:00:00.000Z', receivedQuantity: 100, remainingQuantity: 100, unitCostMinor: 1500 },
      { batchId: 'b2', receivedAt: '2026-01-02T00:00:00.000Z', receivedQuantity: 200, remainingQuantity: 200, unitCostMinor: 1600 },
    ];
    const result = allocateFifo(batches, 120);
    expect(result.allocations).toEqual([
      { batchId: 'b1', quantity: 100, unitCostMinor: 1500 },
      { batchId: 'b2', quantity: 20, unitCostMinor: 1600 },
    ]);
    expect(result.totalCostMinor).toBe(182000);
    expect(result.batches.map(batch => batch.remainingQuantity)).toEqual([0, 180]);
    expect(result.batches[1].unitCostMinor).toBe(1600);
  });
  it('restores cancelled units to their original batches in reverse allocation order', () => {
    const batches = [
      { batchId: 'b1', receivedAt: '2026-01-01T00:00:00.000Z', receivedQuantity: 100, remainingQuantity: 0, unitCostMinor: 1500 },
      { batchId: 'b2', receivedAt: '2026-01-02T00:00:00.000Z', receivedQuantity: 200, remainingQuantity: 180, unitCostMinor: 1600 },
    ];
    const result = restoreFifoAllocations(batches, [
      { batchId: 'b1', quantity: 100, unitCostMinor: 1500 },
      { batchId: 'b2', quantity: 20, unitCostMinor: 1600 },
    ], 20);
    expect(result.map(batch => batch.remainingQuantity)).toEqual([0, 200]);
  });
  it('rejects overselling', () => {
    expect(() => allocateFifo([], 1)).toThrow('Insufficient beverage stock');
  });
});

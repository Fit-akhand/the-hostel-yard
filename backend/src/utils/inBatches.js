// Runs `work` on every item, `size` at a time. Stops starting new ones at `until` (milliseconds) and says how many
// were left. One failure is logged and does not stop the rest.
export const inBatches = async (items, size, work, { until = Infinity, label = 'batch' } = {}) => {
  let next = 0
  const worker = async () => {
    while (next < items.length && Date.now() < until) {
      const item = items[next++]
      try {
        await work(item)
      } catch (error) {
        console.error(`[${label}] one failed:`, error.message)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker))
  return items.length - next
}

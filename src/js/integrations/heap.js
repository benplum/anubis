// Heap (v5) only offers stopTracking(clearState). It lasts one page and has no working
// counterpart (the snippet's startTracking is not implemented), so denied consent stops
// Heap on each page and a mid-page grant takes effect from the next page. Before Heap
// loads, the call is queued on `heapReadyCb`, which the snippet keeps and the SDK runs
// before its init.
function stopHeap() {
  const heap = window.heap;
  if (heap && typeof heap.stopTracking === 'function') {
    heap.stopTracking(true);
    return;
  }
  window.heapReadyCb = window.heapReadyCb || [];
  window.heapReadyCb.push({
    name: 'stopTracking',
    fn() {
      if (window.heap && typeof window.heap.stopTracking === 'function') {
        window.heap.stopTracking(true);
      }
    },
  });
}

export default {
  id: 'heap',
  apply(command, consent) {
    if (consent.analytics_storage !== 'granted') {
      stopHeap();
    }
  },
};

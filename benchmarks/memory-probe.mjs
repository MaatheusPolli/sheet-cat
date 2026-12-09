// Pré-carregado no processo medido (node --import): registra o pico de heap
// e o pico de RSS do sistema operacional e os imprime ao sair.
let peakHeap = 0;
const timer = setInterval(() => {
  peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
}, 10);
timer.unref();
process.on('exit', () => {
  peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
  const peakRss = process.resourceUsage().maxRSS * 1024;
  process.stderr.write(`\n__MEMORY__ ${JSON.stringify({ peakRss, peakHeap })}\n`);
});

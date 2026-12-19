// Stockfish.js starts an asynchronous streaming fetch. HTTP/compile failures
// can otherwise surface only as unhandled rejections inside this worker.
self.addEventListener('unhandledrejection',event=>{
  event.preventDefault();
  self.postMessage('analysis-load-error');
});
importScripts('./vendor/sf19-full/stockfish-19-single.js');

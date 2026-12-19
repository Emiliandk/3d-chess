// One classic worker per active game. No shared memory or network fallback.
export function createLocalEngine(makeWorker = () =>
  new Worker(new URL('./vendor/sf19/stockfish-19-lite-single.js', import.meta.url))) {
  let worker, name = '', active = null;
  function discard() {
    worker?.terminate();
    worker = undefined;
    name = '';
  }
  function search({fen, depth, signal}) {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (active) return Promise.reject(new Error('Motoren er optaget.'));
    return new Promise((resolve, reject) => {
      const cold = !worker;
      const w = worker ??= makeWorker();
      let stage = cold ? 'uci' : 'ready';
      let info = {};
      const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
      const timer = setTimeout(() => fail(new Error('Motoren svarede ikke i tide.')), 20000);
      const abort = () => fail(signal.reason);
      function clear() {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        w.onmessage = w.onerror = w.onmessageerror = null;
        active = null;
      }
      function fail(error) {
        if (active !== abort) return;
        clear();
        discard();
        reject(error);
      }
      active = abort;
      signal.addEventListener('abort', abort, {once:true});
      w.onerror = w.onmessageerror = () => fail(new Error('Motoren kunne ikke indlæses.'));
      w.onmessage = ({data}) => {
        if (active !== abort || typeof data !== 'string') return;
        const line = data.trim();
        if (stage === 'uci') {
          if (line.startsWith('id name ')) name = line.slice(8);
          if (line !== 'uciok') return;
          if (name !== 'Stockfish 19 Lite WASM') return fail(new Error('Ukendt motorversion.'));
          stage = 'ready';
          w.postMessage('setoption name Hash value 16');
          w.postMessage('isready');
        } else if (stage === 'ready' && line === 'readyok') {
          stage = 'search';
          w.postMessage('position fen ' + fen);
          w.postMessage('go depth ' + depth + ' movetime 100');
        } else if (stage === 'search') {
          const score = /^info depth (\d+) .*?score (cp|mate) (-?\d+)/.exec(line);
          if (score) info = {depth:Number(score[1]),
            [score[2] === 'cp' ? 'centipawns' : 'mate']:sign * Number(score[3])};
          if (line.startsWith('bestmove ')) {
            clear();
            resolve({...info, move:line.split(/\s+/)[1]});
          }
        }
      };
      w.postMessage(cold ? 'uci' : 'isready');
    });
  }
  return {search, get name(){ return name; }, dispose(){ active?.(); discard(); }};
}

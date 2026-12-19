import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnalysis} from '../analysis.js';
import {validateLine} from '../analysis-rules.js';

test('reject bounded score, retry with depth 8 and reuse worker for new positions',async t=>{
  const workers=[];
  let ply=0;
  class Stub{
    constructor(url){this.rules=url.href.includes('rules');workers.push(this);this.sent=[];}
    terminate(){this.stopped=true;this.port?.close();}
    postMessage(m){
      this.sent.push(m);
      const send=data=>queueMicrotask(()=>this.onmessage?.({data}));
      if(this.rules){send(validateLine(m.history,m.pv));return;}
      if(m.progressPort){this.port=m.progressPort;return;}
      if(m==='uci'){send('id name Stockfish 19 WASM');send('uciok');}
      if(m==='isready')send('readyok');
      if(m.startsWith('position'))ply=m.includes('e7e5')?2:m.includes('e2e4')?1:0;
      if(m.startsWith('go')){
        const move=['e2e4','e7e5','g1f3'][ply];
        const bound=m.startsWith('go depth 18');
        send('info depth '+(bound?'16':'8')+' seldepth 18 score cp 30 '+(bound?'lowerbound ':'')+'nodes 5 pv '+move);
        send('bestmove '+move);
      }
    }
  }
  const original=globalThis.Worker;
  globalThis.Worker=Stub;
  const a=createAnalysis();
  t.after(()=>{a.dispose();globalThis.Worker=original;});
  const moves=['e2e4','e7e5'];
  const result=await a.compare(moves,0,()=>{});
  assert.equal(result.before.depth,8);
  assert.equal(result.after.value,-30);
  await a.compare(moves,1,()=>{});
  assert.equal(workers.length,2);
  assert.equal(workers[0].sent.filter(m=>typeof m==='string'&&m.startsWith('go')).length,6);
  a.dispose();
  assert.ok(workers.every(w=>w.stopped));
});

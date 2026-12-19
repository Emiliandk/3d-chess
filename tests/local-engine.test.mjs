import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalEngine} from '../local-engine.js';
import {createGame} from '../game.js';

const fen='rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
function harness() {
  const workers=[];
  const engine=createLocalEngine(()=>{
    const w={sent:[], postMessage(m){this.sent.push(m);}, terminate(){this.dead=true;},
      emit(data){this.onmessage({data});},
      ready(){this.emit('id name Stockfish 19 Lite WASM');this.emit('uciok');this.emit('readyok');}};
    workers.push(w);
    return w;
  });
  return {engine,workers};
}
test('lazy worker, verified identity, bounded UCI search and white-relative cp/mate',async()=>{
  const {engine,workers}=harness();
  assert.equal(workers.length,0);
  assert.equal(engine.name,'');
  for(const depth of [3,6,9,12,15,18]){
    const task=engine.search({fen,depth,signal:new AbortController().signal});
    const w=workers[0];
    if(depth===3)w.ready();else w.emit('readyok');
    assert.equal(workers.length,1);
    assert.deepEqual(w.sent.slice(-2),['position fen '+fen,'go depth '+depth+' movetime 100']);
    const mate=depth===18;
    w.emit('info depth 3 seldepth 4 score '+(mate?'mate':'cp')+' -6 nodes 53');
    w.emit('bestmove e7e5 ponder g1f3');
    assert.deepEqual(await task,{move:'e7e5',depth:3,[mate?'mate':'centipawns']:6});
  }
  engine.dispose();
});
test('wrong version cannot start a search',async()=>{
  const {engine,workers}=harness();
  const task=engine.search({fen,depth:3,signal:new AbortController().signal});
  workers[0].emit('id name Stockfish 18'); workers[0].emit('uciok');
  await assert.rejects(task,/Ukendt/);
  assert.equal(engine.name,'');
  assert.deepEqual(workers[0].sent,['uci']);
});
test('abort kills the stale worker and ignores queued replies',async()=>{
  const {engine,workers}=harness();
  const c=new AbortController();
  const task=engine.search({fen,depth:18,signal:c.signal});
  workers[0].ready();
  const stale=workers[0].onmessage;
  c.abort(); await assert.rejects(task,{name:'AbortError'});
  assert.ok(workers[0].dead);
  const next=engine.search({fen,depth:3,signal:new AbortController().signal});
  workers[1].ready();stale({data:'bestmove a7a5'});
  workers[1].emit('bestmove e7e5');
  assert.equal((await next).move,'e7e5');
  engine.dispose();
});
test('local illegal reply is rejected and retry preserves position',async()=>{
  let count=0;
  const game=createGame({localEngine:{search:async()=>({move:count++?'e7e5':'e7e3'}),dispose(){}}});
  await game.start();game.selectSquare(6,4);game.selectSquare(4,4);
  for(let i=0;i<100&&!game.getState().engine.failed;i++)await new Promise(r=>setTimeout(r,5));
  assert.match(game.getState().engine.error,/ulovligt/);
  assert.deepEqual(game.exportGame().moves,['e2e4']);
  await game.retryEngine();
  assert.deepEqual(game.exportGame().moves,['e2e4','e7e5']);
  game.dispose();
});

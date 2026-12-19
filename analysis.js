const expected='Stockfish 19 WASM';
const decimal=n=>(n>0?'+':'')+(n/100).toFixed(2).replace('.',',');
export function formatScore(s){
  if(s.terminal)return s.terminal;
  if(s.type==='mate')return (s.value>0?'Hvid':'Sort')+' har mat i '+Math.abs(s.value);
  return decimal(s.value);
}
export function comparison(a,b){
  if(b.terminal)return 'Partiet slutter her.';
  if(a.type!=='cp'||b.type!=='cp')return 'En matvariant kan ikke måles i bønder.';
  return 'Ændring for hvid: '+decimal(b.value-a.value)+' bønder.';
}
export function readScore(line,ply){
  const m=/^info depth (\d+) .*?score (cp|mate) (-?\d+) .*?\bpv (.+)$/.exec(line);
  if(!m||/\b(upperbound|lowerbound)\b/.test(line))return null;
  return {depth:Number(m[1]),type:m[2],value:Number(m[3])*(ply%2?-1:1),pv:m[4].trim().split(/\s+/)};
}

// One outstanding exchange per worker. Cancellation kills both workers,
// including any in-flight download or history replay.
export function createAnalysis(){
  let engine, rules, channel, pending, searching=false, name='';
  let ticket=0, queue=Promise.resolve();
  const cache=new Map();
  function dispose(){
    pending?.(new Error('Afbrudt'));
    engine?.terminate();
    rules?.terminate();
    channel?.port1.close();
    engine=rules=channel=null;
    name='';
    ticket++;
  }
  function exchange(worker,send,receive,timeout=12000){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(new Error('Timeout')),timeout);
      function finish(error,value){
        clearTimeout(timer);
        pending=null;
        worker.onmessage=worker.onerror=worker.onmessageerror=null;
        if(error)reject(error);else resolve(value);
      }
      pending=finish;
      worker.onerror=worker.onmessageerror=()=>finish(new Error('Worker'));
      worker.onmessage=({data})=>{
        try{
          const value=receive(data);
          if(value!==undefined)finish(null,value);
        }catch(error){finish(error);}
      };
      try{send();}catch(error){finish(error);}
    });
  }
  async function start(progress){
    progress('Henter Stockfish Full…',0);
    const loader=new URL('./analysis-loader.js',import.meta.url);
    // Upstream accepts the WASM URL as an encoded worker fragment.
    loader.hash=encodeURIComponent(new URL('./vendor/sf19-full/stockfish-19-single.wasm',import.meta.url).href);
    engine=new Worker(loader);
    channel=new MessageChannel();
    const port=channel.port1;
    port.onmessage=({data})=>{
      if(name||port!==channel?.port1)return;
      if(data.percent>=1)progress('Starter motoren…');
      else progress('Henter Stockfish Full…',data.loaded);
    };
    let identity;
    await exchange(engine,()=>{
      engine.postMessage({progressPort:channel.port2},[channel.port2]);
      engine.postMessage('uci');
    },line=>{
      if(line==='analysis-load-error')throw new Error('Download');
      if(line.startsWith('id name '))identity=line.slice(8).trim();
      if(line==='uciok'){
        if(identity!==expected)throw new Error('Forkert motor');
        name=identity;
        engine.postMessage('setoption name Hash value 16');
        engine.postMessage('isready');
      }
      if(line==='readyok'&&name)return true;
    },180000);
    rules=new Worker(new URL('./analysis-rules.js',import.meta.url),{type:'module'});
  }
  function compare(moves,index,progress){
    const id=++ticket;
    function check(){
      if(ticket!==id)throw new Error('Afbrudt');
    }
    // Let a stopped search drain its final bestmove before sending any
    // new position. Reuse the 99 MB worker even across rapid navigation.
    if(searching)engine.postMessage('stop');
    const job=queue.then(async()=>{
      check();
      if(!rules){
        try{await start(progress);}
        catch(error){
          engine?.terminate();
          channel?.port1.close();
          engine=channel=null;
          name='';
          throw error;
        }
      }
      check();
      const stage=label=>depth=>progress(name+' · '+label+(depth?' · dybde '+depth:'…'));
      const first=stage('Før trækket'), second=stage('Efter trækket');
      first();
      const before=await position(moves,index,first,check);
      check();
      second();
      const after=await position(moves,index+1,second,check);
      check();
      if(before.terminal||!before.line)throw new Error('Ingen variant');
      return {name,before,after};
    });
    queue=job.catch(()=>{});
    return job;
  }
  async function position(moves,n,progress,check){
    if(cache.has(n))return cache.get(n);
    const history=moves.slice(0,n);
    const validate=pv=>exchange(rules,()=>rules.postMessage({history,pv}),reply=>{
      if(!reply.ok)throw new Error('Ulovlig variant');
      return reply;
    });
    const state=await validate([]);
    check();
    if(state.terminal)return state;
    async function search(depth){
      const exact=new Map();
      searching=true;
      try{
        return await exchange(engine,()=>{
          engine.postMessage('position startpos'+(n?' moves '+history.join(' '):''));
          engine.postMessage('go depth '+depth+' movetime 700');
        },line=>{
          const info=readScore(line,n);
          if(info){exact.set(info.pv[0],info);progress(info.depth);}
          if(line.startsWith('bestmove '))return exact.get(line.split(' ')[1])||null;
        });
      }finally{searching=false;}
    }
    // A timed search can finish with only a bound for its preferred move.
    // Require an exact score for that move or run one shorter search.
    let score=await search(18);
    check();
    if(!score){score=await search(8);check();}
    if(!score)throw new Error('Ufuldstændigt svar');
    const checked=await validate(score.pv.slice(0,Math.min(8,1000-n)));
    check();
    const result={...score,line:checked.line};
    cache.set(n,result);
    return result;
  }
  return {compare,dispose};
}

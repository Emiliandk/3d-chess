import {createGame} from './game.js';

// Detached replay never starts a playing engine, reads storage or mutates the board.
export function validateLine(history,pv){
  const game=createGame();
  try{
    if(!game.restoreGame({version:1,humanColor:'w',targetDepth:3,moves:[...history,...pv]}))return {ok:false};
    const state=game.getState();
    const line=state.moveLog.slice(history.length).map(({uci,text},j)=>{
      const i=history.length+j;
      const number=i%2===0?Math.floor(i/2)+1+'. ':j===0?Math.floor(i/2)+1+'… ':'';
      const move=text.startsWith('O-')?text:
        text.replace(/^([KQRBN]?)(?:[a-h]x|x)?([a-h][1-8])(.*)$/,(_,piece,to,end)=>
          piece+uci.slice(0,2)+(text.includes('x')?'×':'–')+to+end);
      return number+move;
    }).join(' ');
    const terminal=state.result==='checkmate'?(state.turn==='w'?'Sort vinder':'Hvid vinder'):
      state.gameOver?'Remis':null;
    return {ok:true,line,terminal};
  }finally{game.dispose();}
}
if(typeof self!=='undefined')self.onmessage=({data})=>self.postMessage(validateLine(data.history,data.pv));

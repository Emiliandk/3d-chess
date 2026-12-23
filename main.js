import {createLocalEngine} from './local-engine.js';
import {createGame} from './game.js';
import {createChessScene} from './scene.js';
import {createGameStorage} from './game-storage.js';
import {createBackupText,parseBackupText,MAX_BACKUP_BYTES} from './game-backup.js';

const $=id=>document.getElementById(id);
// Media queries detect available input; pointer events distinguish actual touch
// from a mouse/trackpad on mixed-input devices. Do not intercept game input.
function trackPointerMode(event){
  const type=event.pointerType;
  if(type!=='mouse'&&type!=='touch'&&type!=='pen')return;
  const mode=type==='mouse'?'mouse':'contact';
  if(document.documentElement.dataset.inputMode!==mode)document.documentElement.dataset.inputMode=mode;
}
for(const type of ['pointerover','pointermove','pointerdown'])document.addEventListener(type,trackPointerMode,{capture:true,passive:true});
const storage=createGameStorage();
const saved=storage.load();
let savedGame=saved?.game||null;
let awaitingResume=Boolean(savedGame?.moves.length);
let saveEnabled=false;
let sceneView=null,sceneReady=false,lastColor='w';
let droneState={running:false,reducedMotion:false};
let viewMode=['play','room'].includes(saved?.viewMode)?saved.viewMode:window.matchMedia('(max-width: 900px)').matches?'play':'room';
const promotion=$('promotionModal'),resetModal=$('resetModal'),drawModal=$('drawModal');
const importModal=$('importModal'),resumeModal=$('resumeModal');
let pendingImport=null,importReading=false,importFocus=null;
const drawLabels={'threefold':'tredje gentagelse','fifty-move':'50-træksreglen','fivefold':'femte gentagelse','seventy-five-move':'75-træksreglen','insufficient-material':'utilstrækkeligt materiale'};
let previousFocus=null,resetFocus=null,resetOptions=null;

function persist(){
  if(!saveEnabled||awaitingResume)return;
  $('saveMessage').textContent=storage.save(game.exportGame(),viewMode)
    ?'Dit parti gemmes automatisk i denne browser.'
    :'Denne browser kunne ikke gemme partiet. Du kan stadig spille, så længe siden er åben.';
}
function showViewMode(mode){viewMode=mode;$('viewPlay').setAttribute('aria-pressed',String(mode==='play'));$('viewRoom').setAttribute('aria-pressed',String(mode==='room'));persist();}
function showDroneState(state){
  droneState=state;
  $('droneToggle').setAttribute('aria-pressed',String(state.running));
  $('droneLabel').textContent=state.reducedMotion?'Rotation slået fra':(state.running?'Stop rotation':'Start rotation');
  $('droneToggle').title=state.reducedMotion?'Rotation er slået fra ved reduceret bevægelse.':state.running?'Stop rotation (mellemrum)':'Start rotation (mellemrum)';
  $('droneMessage').textContent=state.reducedMotion?'Rotation er slået fra ved reduceret bevægelse.':state.running?'Rotation rundt om brættet er startet.':'Rotationen er sat på pause.';
  syncControls(game.getState());
}
function syncControls(s){
  const playable=sceneReady&&!awaitingResume;
  for(const id of ['newGame','humanColor','skillLevel','retryEngine','claimDraw'])$(id).disabled=!playable;
  for(const id of ['viewPlay','viewRoom','resumeButton','freshButton'])$(id).disabled=!sceneReady;
  $('droneToggle').disabled=!sceneReady||droneState.reducedMotion;
  $('reviewOpen').disabled=!playable||!s.moveLog.length||!!s.pendingPromotion||(!s.gameOver&&s.turn!==s.humanColor);
  $('undo').disabled=$('mobileUndo').disabled=!playable||!s.canUndo;
  $('exportGame').disabled=$('exportBeforeImport').disabled=!(sceneReady||savedGame);
  $('importGame').disabled=!sceneReady||importReading||Boolean(pendingImport);
}
function formatEval(engine){if(!engine.eval)return engine.thinking?'Motoren vurderer stillingen…':'Vurderingen vises efter computerens træk.';const value=Number(engine.eval.value);const depth=engine.depth?` · dybde ${engine.depth}`:'';if(engine.eval.type==='mate')return `${value>=0?'Hvid':'Sort'} har mat i ${Math.abs(value)}${depth}`;return `Vurdering (hvid): ${value>0?'+':''}${value.toFixed(2)}${depth}`;}
function statusFor(s){if(s.result==='checkmate')return `Skakmat · ${s.turn==='w'?'sort':'hvid'} vinder`;if(s.result==='stalemate')return 'Remis · pat';if(s.result==='draw')return `Remis · ${drawLabels[s.drawReason]||'partiet er afsluttet'}`;if(s.pendingPromotion)return 'Vælg bondens nye brik';if(s.turn===s.engineColor){if(s.engine.failed)return 'Motoren kunne ikke svare';return `Stockfish tænker${s.inCheck?' · skak':''}…`;}return `Din tur · ${s.humanColor==='w'?'hvid':'sort'}${s.inCheck?' · skak':''}`;}
function showState(s){
  sceneView?.update(s);
  if(sceneView&&s.humanColor!==lastColor){sceneView.resetView(s.humanColor);lastColor=s.humanColor;}
  const status=awaitingResume?'Et gemt parti er klar til at fortsætte.':statusFor(s);
  $('statusText').textContent=$('mobileStatus').textContent=status;
  $('status').dataset.error=String(s.engine.failed);
  syncControls(s);
  const canClaim=s.turn===s.humanColor&&!s.gameOver&&!awaitingResume&&Boolean(s.drawClaims?.current.length||s.drawClaims?.intended.length);
  $('claimDraw').hidden=!canClaim;
  if(!canClaim&&drawModal.open)drawModal.close();
  $('humanColor').value=s.humanColor;$('skillLevel').value=String(s.engine.targetDepth);
  $('engineBadge').textContent=`DYBDE ${s.engine.targetDepth}`;
  $('engineName').textContent=localEngine?.name||'Stockfish';
  $('engineState').textContent=s.gameOver?'Partiet er afsluttet.':s.engine.failed?'Motoren kunne ikke svare. Prøv igen.':s.engine.thinking?'Finder computerens næste træk…':localEngine?.name?'Kører i din browser':'Indlæses ved computerens første træk';
  $('engineState').title=s.engine.failed?s.engine.error:'';
  $('engineEval').textContent=s.gameOver?statusFor(s):formatEval(s.engine);$('retryEngine').hidden=!s.engine.failed||s.gameOver;
  $('moveCount').textContent=s.moveLog.length+' træk';
  const moves=$('moves');moves.replaceChildren();
  if(!s.moveLog.length){const p=document.createElement('p');p.className='empty-history';p.textContent='Ingen træk endnu. Hvid lægger ud.';moves.append(p);}
  else for(let i=0;i<s.moveLog.length;i+=2){const row=document.createElement('div');row.className='move-row';const no=document.createElement('span');no.className='move-no';no.textContent=`${i/2+1}.`;const w=document.createElement('span'),b=document.createElement('span');w.textContent=s.moveLog[i]?.text||'';b.textContent=s.moveLog[i+1]?.text||'';row.append(no,w,b);moves.append(row);}
  moves.scrollTop=moves.scrollHeight;
  if(s.pendingPromotion&&!promotion.open){previousFocus=document.activeElement;promotion.showModal();promotion.querySelector('[data-promote]').focus();}
  else if(!s.pendingPromotion&&promotion.open){promotion.close();previousFocus?.focus();}
  persist();
}
const localEngine=createLocalEngine();
const game=createGame({onChange:showState,localEngine});
// Analysis uses a detached history. No module or worker is loaded before consent.
const review=$('reviewDialog'), ply=$('reviewPly');
let snapshot, analysis, generation=0;
function endReview(){
  generation++;
  analysis?.dispose();
  analysis=null;
  snapshot=null;
}
function dismissReview(){
  endReview();
  review.close();
  $('reviewOpen').focus();
}
function moveLabel(i){
  const move=snapshot[i];
  return Math.floor(i/2)+1+(i%2?'… ':'. ')+move.text+' ('+move.uci.slice(0,2)+'–'+move.uci.slice(2)+')';
}
function reviewNav(){
  $('reviewPrev').disabled=ply.selectedIndex<=0;
  $('reviewNext').disabled=ply.selectedIndex>=snapshot.length-1;
}
$('reviewOpen').addEventListener('click',()=>{
  if($('reviewOpen').disabled)return;
  snapshot=game.getState().moveLog;
  ply.replaceChildren(...snapshot.map((m,i)=>new Option(moveLabel(i),String(i))));
  const color=game.getState().humanColor;
  const last=snapshot.map(m=>m.color).lastIndexOf(color);
  ply.selectedIndex=last<0?snapshot.length-1:last;
  reviewNav();
  $('reviewStatus').textContent='';
  $('reviewStart').hidden=false;
  $('reviewStart').textContent='Hent og analysér';
  $('reviewCancel').textContent='Annuller';
  $('reviewProgress').hidden=$('reviewResult').hidden=true;
  $('reviewInfo').hidden=false;
  review.showModal();
});
async function runReview(){
  const id=++generation;
  const i=ply.selectedIndex;
  const current=()=>id===generation&&review.open;
  const status=$('reviewStatus'), bar=$('reviewProgress');
  $('reviewInfo').hidden=$('reviewStart').hidden=$('reviewResult').hidden=true;
  $('reviewCancel').textContent='Afbryd';
  if(document.activeElement===document.body)$('reviewCancel').focus();
  status.textContent='Forbereder analyse…';
  bar.hidden=true;
  try {
    const {createAnalysis,formatScore,comparison}=await import('./analysis.js');
    if(!current())return;
    analysis??=createAnalysis();
    const result=await analysis.compare(snapshot.map(m=>m.uci),i,(message,bytes)=>{
      if(!current())return;
      status.textContent=message;
      bar.hidden=bytes===undefined;
      if(!bar.hidden)bar.value=bytes;
    });
    if(!current())return;
    const {before,after}=result;
    $('reviewBefore').textContent=formatScore(before);
    $('reviewAfter').textContent=formatScore(after);
    $('reviewDepthA').textContent='Dybde '+before.depth;
    $('reviewDepthB').textContent=after.terminal?'Slutstilling':'Dybde '+after.depth;
    $('reviewDelta').textContent=comparison(before,after);
    $('reviewSuggestion').textContent=before.pv[0]===snapshot[i].uci?
      'Motoren foreslår samme træk':'Motorens alternativ før trækket';
    $('reviewLine').textContent=before.line;
    $('reviewResult').hidden=false;
    $('reviewCancel').textContent='Luk';
    status.textContent=result.name+' · '+moveLabel(i);
  }catch{
    if(!current())return;
    analysis?.dispose();
    analysis=null;
    bar.hidden=true;
    status.textContent='Analysen kunne ikke gennemføres. Kontrollér forbindelsen og ledig hukommelse. Partiet er bevaret.';
    $('reviewStart').textContent='Prøv igen';
    $('reviewStart').hidden=false;
    $('reviewCancel').textContent='Luk';
  }
}
function chooseReview(){
  reviewNav();
  if($('reviewStart').hidden)void runReview();
}
ply.addEventListener('change',chooseReview);
$('reviewPrev').addEventListener('click',()=>{ply.selectedIndex--;chooseReview();});
$('reviewNext').addEventListener('click',()=>{ply.selectedIndex++;chooseReview();});
$('reviewStart').addEventListener('click',runReview);
$('reviewCancel').addEventListener('click',dismissReview);
$('reviewClose').addEventListener('click',dismissReview);
review.addEventListener('cancel',event=>{event.preventDefault();dismissReview();});
review.addEventListener('close',()=>{if(!review.open)endReview();});
window.addEventListener?.('pagehide',()=>{if(review.open)dismissReview();});

function finishResumeChoice(){awaitingResume=false;savedGame=null;saveEnabled=true;$('resumeGame').hidden=true;if(resumeModal.open)resumeModal.close();showState(game.getState());}
function offerResumeChoice(){
  if(!awaitingResume||!sceneReady)return false;
  sceneView?.pauseDrone();
  if(!resumeModal.open&&!resetModal.open&&!importModal.open){resumeModal.showModal();$('resumeContinue').focus();}
  return true;
}
async function startFresh(options={},returnFocus=null){
  const fromResume=awaitingResume;
  finishResumeChoice();game.newGame(options);sceneView?.resetView(game.getState().humanColor);
  if(fromResume)$('boardCanvas').focus({preventScroll:true});
  else returnFocus?.focus({preventScroll:true});
  await game.start();
}
function requestNewGame(options={},returnFocus=document.activeElement){
  $('humanColor').value=game.getState().humanColor;
  if(game.getState().moveLog.length||savedGame?.moves.length){resetOptions=options;resetFocus=returnFocus;resetModal.returnValue='';resetModal.showModal();}
  else void startFresh(options);
}
$('newGame').addEventListener('click',()=>requestNewGame());
$('freshButton').addEventListener('click',()=>requestNewGame({},$('freshButton')));
async function resumeSavedGame(){
  if(!savedGame||!game.restoreGame(savedGame)){
    finishResumeChoice();
    $('saveMessage').textContent='Det gemte parti kunne ikke gendannes. Et nyt parti er klar.';
  }else finishResumeChoice();
  $('boardCanvas').focus({preventScroll:true});
  await game.start();
}
$('resumeButton').addEventListener('click',resumeSavedGame);
$('resumeContinue').addEventListener('click',async()=>{resumeModal.close();await resumeSavedGame();});
$('resumeFresh').addEventListener('click',()=>{resumeModal.close();requestNewGame({},$('boardCanvas'));});
resumeModal.addEventListener('close',()=>{if(!resetModal.open&&!importModal.open&&!promotion.open)$('boardCanvas').focus();});
document.addEventListener('fullscreenchange',()=>{if(document.fullscreenElement)offerResumeChoice();});
// A dialog close event can wait for the next 3D frame. Cancel the search
// on confirmation so an old reply cannot be saved during that interval.
resetModal.addEventListener('submit',event=>{
  if(event.submitter?.value!=='confirm')return;
  event.preventDefault();
  const options=resetOptions,returnFocus=resetFocus;
  resetOptions=null;resetFocus=null;
  resetModal.close('');
  void startFresh(options,returnFocus);
});
resetModal.addEventListener('close',()=>{
  const options=resetOptions,returnFocus=resetFocus;
  resetOptions=null;resetFocus=null;
  if(resetModal.returnValue==='confirm'&&options)void startFresh(options,returnFocus);
  else returnFocus?.focus({preventScroll:true});
});
$('undo').addEventListener('click',()=>game.undo());
$('mobileUndo').addEventListener('click',()=>game.undo());
$('claimDraw').addEventListener('click',()=>{
  const claims=game.getState().drawClaims;
  if(claims.current.length){game.claimDraw();return;}
  const select=$('drawMove');select.replaceChildren();
  for(const move of claims.intended){const option=document.createElement('option');option.value=move.uci;option.textContent=`${move.uci.slice(0,2)} → ${move.uci.slice(2,4)}${move.uci[4]?' (forvandling til '+({q:'dronning',r:'tårn',b:'løber',n:'springer'}[move.uci[4]])+')':''} · ${move.reasons.map(reason=>drawLabels[reason]).join(' / ')}`;select.append(option);}
  if(select.options.length){drawModal.returnValue='';drawModal.showModal();}
});
$('confirmDraw').addEventListener('click',e=>{e.preventDefault();const move=$('drawMove').value;drawModal.close();game.claimDraw(move);$('boardCanvas').focus();});
$('viewPlay').addEventListener('click',()=>sceneView?.setViewMode('play'));
$('viewRoom').addEventListener('click',()=>sceneView?.setViewMode('room'));
$('droneToggle').addEventListener('click',()=>sceneView?.toggleDrone());
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||(event.code!=='Space'&&event.key!==' ')||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  if(!sceneReady||droneState.reducedMotion||[promotion,resetModal,drawModal,importModal,resumeModal,$('reviewDialog')].some(dialog=>dialog.open))return;
  // Preserve Space's native action on focused controls and in editable content.
  if(event.target?.closest('button,a,input,textarea,select,summary,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'))return;
  // Capture before the canvas: its other keys pause the camera, and Enter
  // continues to select/move pieces. A held Space toggles only once.
  event.preventDefault();event.stopPropagation();
  if(!event.repeat)sceneView.toggleDrone();
},true);
$('humanColor').addEventListener('change',e=>requestNewGame({humanColor:e.target.value}));
$('skillLevel').addEventListener('change',e=>game.setDepth(e.target.value));
$('retryEngine').addEventListener('click',()=>game.retryEngine());
$('reloadScene').addEventListener('click',()=>location.reload());
function downloadBackup(){
  try{
    const record=awaitingResume?{game:savedGame,viewMode:saved.viewMode}: {game:game.exportGame(),viewMode};
    const now=new Date();
    const text=createBackupText(record.game,record.viewMode,now);
    const blob=new window.Blob([text],{type:'application/json'});
    const url=window.URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;link.download=`chess-parti-${now.toISOString().replace(/[:.]/g,'-')}.json`;
    document.body.append(link);link.click();link.remove();
    window.setTimeout(()=>window.URL.revokeObjectURL(url),1000);
    $('backupMessage').textContent='Backupfilen er klar til at blive gemt. Behold den et sikkert sted.';
  }catch(error){$('backupMessage').textContent=error.message||'Backupfilen kunne ikke oprettes. Prøv igen.';}
}
$('exportGame').addEventListener('click',downloadBackup);
$('exportBeforeImport').addEventListener('click',downloadBackup);
$('importGame').addEventListener('click',()=>{$('backupFile').click();});
$('backupFile').addEventListener('change',async()=>{
  const file=$('backupFile').files?.[0];$('backupFile').value='';
  if(!file||importReading||pendingImport)return;
  importFocus=document.activeElement;importReading=true;syncControls(game.getState());
  try{
    if(file.size>MAX_BACKUP_BYTES)throw new Error('Backupfilen er for stor. Vælg en Chess-backup på højst 100 KB.');
    const record=parseBackupText(await file.text());
    pendingImport=record;
    $('importDescription').textContent=`Filen indeholder ${record.game.moves.length} træk, og du spiller som ${record.game.humanColor==='w'?'hvid':'sort'}. Gendannelse erstatter dit nuværende og lokalt gemte parti.`;
    importModal.returnValue='';importModal.showModal();
    $('backupMessage').textContent='Backupfilen er kontrolleret. Bekræft gendannelsen, eller behold dit parti.';
  }catch(error){pendingImport=null;$('backupMessage').textContent=error.message||'Backupfilen kunne ikke læses. Dit parti er bevaret.';}
  finally{importReading=false;syncControls(game.getState());}
});
importModal.addEventListener('close',async()=>{
  const record=pendingImport;pendingImport=null;syncControls(game.getState());importFocus?.focus();
  if(importModal.returnValue!=='confirm'||!record){$('backupMessage').textContent='Gendannelsen er annulleret. Dit parti er bevaret.';return;}
  // Suppress autosave until the complete validated position and view are ready.
  const wasSaveEnabled=saveEnabled;saveEnabled=false;
  if(!game.restoreGame(record.game)){saveEnabled=wasSaveEnabled;$('backupMessage').textContent='Partiet kunne ikke gendannes. Dit nuværende parti er bevaret.';return;}
  sceneView?.setViewMode(record.viewMode);
  finishResumeChoice();
  $('backupMessage').textContent='Partiet er gendannet. Behold backupfilen som en ekstra kopi.';
  await game.start();
});
promotion.querySelectorAll('[data-promote]').forEach(button=>button.addEventListener('click',()=>game.promote(button.dataset.promote)));
promotion.addEventListener('cancel',e=>{e.preventDefault();game.cancelPromotion();});
promotion.addEventListener('close',()=>{if(game.getState().pendingPromotion)game.cancelPromotion();previousFocus?.focus();});
function sceneError(error){console.error('3D scene:',error);sceneReady=false;$('loading').hidden=false;$('loading').setAttribute('role','alert');$('loadingText').textContent='3D-brættet kunne ikke indlæses. Kontrollér forbindelsen, og prøv igen. Din browser skal understøtte WebGL.';$('reloadScene').hidden=false;$('statusText').textContent=$('mobileStatus').textContent='3D-visningen er ikke tilgængelig';syncControls(game.getState());}
if(savedGame&&!awaitingResume){game.restoreGame(savedGame);savedGame=null;}
$('resumeGame').hidden=!awaitingResume;
showViewMode(viewMode);showState(game.getState());
try{
  sceneView=await createChessScene({canvas:$('boardCanvas'),viewMode,canMove:()=>!awaitingResume,onInputBlocked:offerResumeChoice,onViewModeChange:showViewMode,onDroneChange:showDroneState,onSquare:(r,c)=>{if(awaitingResume){if(r>=0)offerResumeChoice();return;}if(r<0)game.clearSelection();else game.selectSquare(r,c);},onReady:()=>{$('loading').hidden=true;},onError:sceneError,onSquareFocus:text=>{$('squareAnnouncement').textContent=text;}});
  sceneReady=true;
  showState(game.getState());
  sceneView.startDrone();
  if(document.fullscreenElement)offerResumeChoice();
  if(!awaitingResume){saveEnabled=true;persist();await game.start();}
}catch(error){sceneError(error);}

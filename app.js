import { Chess, DEFAULT_POSITION } from './chess.mjs';
import { DEMO, CLASSES, parsePgn, parsePosition, summarize, expected, formatScore, pvToSan, annotatedPgn } from './core.mjs';
import { LocalEngine, PRESETS } from './engine.mjs';
import { pieceSvg, PIECE_NAMES } from './pieces.mjs';

const $ = id => document.getElementById(id);
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state = { game: null, evaluations: [], summary: null, selected: 0, flipped: false, busy: false, engine: null, variation: null, preset: 'balanced', run: 0, source: '' };
const isExtension = globalThis.chrome?.runtime?.id;
let playTimer = null, toastTimer = null, installPrompt = null;
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4500); }
const safe = fn => (...args) => { try { Promise.resolve(fn(...args)).catch(e => toast(e.message)); } catch (e) { toast(e.message); } };
function readLibrary() { try { const v = JSON.parse(localStorage.getItem('naqla-library-v1') || '[]'); return Array.isArray(v) ? v.slice(0, 15) : []; } catch { return []; } }
function writeLibrary(entries) { try { localStorage.setItem('naqla-library-v1', JSON.stringify(entries)); $('library-count').textContent = entries.length; } catch { toast('ذاكرة المتصفح ممتلئة. تم التحليل لكن لم يُحفظ في السجل.'); } }
function saveGame() {
  if (!state.game || state.game.kind === 'position') return;
  const key = state.game.pgn;
  const entries = readLibrary().filter(e => e.pgn !== key);
  entries.unshift({ pgn: key, evaluations: state.evaluations, preset: state.preset, savedAt: Date.now() });
  writeLibrary(entries.slice(0, 15));
}
function stopPlayback() { clearInterval(playTimer); playTimer = null; $('play').textContent = '▶'; $('play').setAttribute('aria-label', 'تشغيل المباراة'); }
function setGame(game, source = 'ملف PGN محلي', evaluations = []) {
  state.run++; state.engine?.destroy(); state.engine = null; state.busy = false; stopPlayback();
  Object.assign(state, { game, source, evaluations, selected: 0, variation: null });
  updateSummary(); renderAll(); renderRunState();
}
function updateSummary() { state.summary = summarize(state.game, state.evaluations); }
function currentFen() {
  if (state.variation) return state.variation.index ? state.variation.line[state.variation.index - 1].fen : state.variation.fen;
  return state.game.fens[state.selected];
}
function renderBoard() {
  const c = new Chess(currentFen()), last = !state.variation && state.selected ? state.game.moves[state.selected - 1] : null;
  const files = state.flipped ? 'hgfedcba' : 'abcdefgh';
  const ranks = state.flipped ? [1,2,3,4,5,6,7,8] : [8,7,6,5,4,3,2,1];
  let html = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const sq = files[f] + ranks[r], piece = c.get(sq), dark = (sq.charCodeAt(0) + Number(sq[1])) % 2 === 0;
    html += `<div class="square${dark ? ' dark' : ''}${last && [last.from,last.to].includes(sq) ? ' last-move' : ''}" data-square="${sq}" title="${sq}${piece ? ` · ${PIECE_NAMES[piece.type]} ${piece.color === 'w' ? 'أبيض' : 'أسود'}` : ''}">${piece ? pieceSvg(piece.type,piece.color) : ''}${f === 0 ? `<span class="coord rank">${ranks[r]}</span>` : ''}${r === 7 ? `<span class="coord file">${files[f]}</span>` : ''}</div>`;
  }
  $('board').innerHTML = html;
  $('board').setAttribute('aria-label', `رقعة الشطرنج — ${c.turn() === 'w' ? 'الأبيض' : 'الأسود'} عليه الدور. ${currentFen()}`);
  const evaluation = state.variation ? null : state.evaluations[state.selected];
  const fraction = evaluation ? Math.max(3,Math.min(97,expected(evaluation.cp))) : 50;
  $('eval-white').style.height = `${fraction}%`;
  $('eval-number').textContent = formatScore(evaluation);
  $('eval-bar')?.setAttribute('aria-label', `التقييم ${formatScore(evaluation)}`);
  const arrow = $('best-arrow');
  if (state.variation && state.variation.index === 0 && state.variation.line[0]) {
    const uci = state.variation.line[0].uci;
    const point = square => ({x:files.indexOf(square[0])*100+50,y:ranks.indexOf(Number(square[1]))*100+50});
    const a = point(uci.slice(0,2)), b = point(uci.slice(2,4));
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    arrow.setAttribute('x1',a.x);arrow.setAttribute('y1',a.y);arrow.setAttribute('x2',b.x-dx/len*17);arrow.setAttribute('y2',b.y-dy/len*17);arrow.removeAttribute('hidden');
  } else arrow.setAttribute('hidden','');
  $('ply-counter').textContent = state.variation ? `بديل ${state.variation.index} / ${state.variation.line.length}` : `${state.selected} / ${state.game.moves.length}`;
  const length = state.variation ? state.variation.line.length : state.game.moves.length;
  const index = state.variation ? state.variation.index : state.selected;
  $('first').disabled = $('prev').disabled = index === 0;
  $('next').disabled = $('last').disabled = index === length;
  $('play').disabled = length === 0;
}
function renderPlayers() {
  const g = state.game;
  const names = { w: g.headers.White || 'الأبيض', b: g.headers.Black || 'الأسود' };
  for (const [where,color] of [['top',state.flipped?'w':'b'],['bottom',state.flipped?'b':'w']]) {
    $(`${where}-player`).textContent = names[color];
    $(`${where}-meta`).textContent = `${color === 'w' ? 'القطع البيضاء' : 'القطع السوداء'}${g.headers[color==='w'?'WhiteElo':'BlackElo'] ? ` · ${g.headers[color==='w'?'WhiteElo':'BlackElo']}` : ''}`;
    $(`${where}-result`).textContent = g.result === '1/2-1/2' ? '½' : g.result === '1-0' ? (color==='w'?'1':'0') : g.result === '0-1' ? (color==='b'?'1':'0') : '—';
    const avatar = $(`${where}-player`).parentElement.previousElementSibling;
    avatar.className = `avatar ${color==='w'?'light':'dark'}-avatar`; avatar.textContent = color==='w'?'♔':'♚';
  }
  $('white-label').textContent = names.w; $('black-label').textContent = names.b;
  $('game-date').textContent = g.headers.Date?.replaceAll('.',' / ') || 'مراجعة محلية';
  $('result-badge').textContent = g.kind === 'position' ? 'وضعية' : g.result.replaceAll('-','–');
  $('game-source').textContent = state.source;
}
function renderSummary() {
  for (const [side,color] of [['white','w'],['black','b']]) {
    const value = state.summary.sides[color].accuracy;
    $(`${side}-accuracy`).innerHTML = `${value === null ? '—' : value.toFixed(1)}<small>%</small>`;
  }
  $('classifications').innerHTML = Object.entries(CLASSES).filter(([key])=>key!=='forced').map(([key,v])=>`<div class="class-row"><b>${state.summary.sides.w.count ? state.summary.sides.w.counts[key] : '—'}</b><span class="class-label"><i class="class-symbol" style="background:${v.color}">${v.symbol}</i>${v.label}</span><b>${state.summary.sides.b.count ? state.summary.sides.b.counts[key] : '—'}</b></div>`).join('');
  const forced = state.summary.sides.w.counts.forced + state.summary.sides.b.counts.forced;
  if (forced) $('classifications').innerHTML += `<div class="class-row"><b>${state.summary.sides.w.counts.forced}</b><span class="class-label">نقلات إجبارية</span><b>${state.summary.sides.b.counts.forced}</b></div>`;
}
function renderMoves() {
  const scroll = $('move-list').scrollTop;
  const moves = state.game.moves;
  let html = '';
  for (let i=0;i<moves.length;) {
    const start = i, number = Number(moves[i].before.split(' ')[5]);
    let white = null, black = null;
    if (moves[i].color === 'w') white=i++;
    if (i<moves.length && moves[i].color === 'b') black=i++;
    if (start===i) break;
    const cell = j => {
      if (j===null) return '<span></span>';
      const a = state.summary.annotated[j], meta = a ? CLASSES[a.type] : null;
      return `<button class="move-button${state.selected===j+1?' active':''}" data-ply="${j+1}" aria-label="${number}${moves[j].color==='b'?'...':'.'} ${escape(moves[j].san)}${meta?' '+meta.label:''}" ${state.selected===j+1?'aria-current="step"':''}><strong>${escape(moves[j].san)}</strong>${meta?`<span class="class-symbol" title="${meta.label}" style="background:${meta.color}">${meta.symbol}</span>`:''}<span class="move-eval">${formatScore(state.evaluations[j+1])}</span></button>`;
    };
    html += `<div class="move-row"><span class="move-number">${number}.</span>${cell(white)}${cell(black)}</div>`;
  }
  $('move-list').innerHTML = html || '<p class="empty-state" dir="rtl">تحليل وضعية واحدة — لا يوجد سجل نقلات.</p>';
  $('move-list').scrollTop = scroll;
}
function criticalMoments() { return state.summary.annotated.map((a,i)=>a?{...a,i}:null).filter(a=>a&&a.loss>=4).sort((a,b)=>b.loss-a.loss).slice(0,6); }
function renderMoments() {
  const moments = criticalMoments();
  $('moment-count').textContent = moments.length;
  $('moments').innerHTML = moments.length ? moments.map(a=>{
    const m=state.game.moves[a.i],v=CLASSES[a.type];
    return `<button class="moment" data-ply="${a.i+1}"><i class="class-symbol" style="background:${v.color}">${v.symbol}</i><b dir="ltr">${Number(m.before.split(' ')[5])}${m.color==='w'?'.':'...'} ${escape(m.san)}</b><small>${v.label}</small><span>−${a.loss.toFixed(1)}% أفضلية</span></button>`;
  }).join('') : `<p class="empty-state">${state.evaluations.length ? 'لم تظهر خسارة أفضلية كبيرة في النقلات التي تم تحليلها.' : 'لحظات التعلّم هتظهر هنا بعد التحليل.'}</p>`;
}
function renderChart() {
  const n = Math.max(1,state.game.fens.length-1),values=state.evaluations;
  const points=values.map((e,i)=>`${8+i/n*604},${102-expected(e.cp)*.94}`).join(' ');
  let svg='<line x1="8" y1="55" x2="612" y2="55" stroke="#dbe6de" stroke-dasharray="4 4"/>';
  if(values.length){
    svg+=`<defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3a9d8e" stop-opacity=".2"/><stop offset="100%" stop-color="#3a9d8e" stop-opacity=".02"/></linearGradient></defs><polygon points="8,108 ${points} ${8+(values.length-1)/n*604},108" fill="url(#chart-fill)"/><polyline points="${points}" fill="none" stroke="#369789" stroke-width="2.5" stroke-linejoin="round"/>`;
    criticalMoments().forEach(a=> {const i=a.i+1;if(values[i])svg+=`<circle cx="${8+i/n*604}" cy="${102-expected(values[i].cp)*.94}" r="4" fill="${CLASSES[a.type].color}"/>`;});
    const e=values[state.selected];
    if(e)svg+=`<line x1="${8+state.selected/n*604}" y1="4" x2="${8+state.selected/n*604}" y2="106" stroke="#5b7780" opacity=".45"/><circle cx="${8+state.selected/n*604}" cy="${102-expected(e.cp)*.94}" r="4" fill="#193348" stroke="white" stroke-width="2"/>`;
  }
  $('eval-chart').innerHTML=svg;$('chart-empty').hidden=values.length>0;
}
function renderCoach() {
  const pos=state.game.kind==='position',i=state.selected-1,a=state.summary.annotated[i];
  $('coach-score').textContent=formatScore(state.evaluations[state.selected]);
  if(pos && state.evaluations[0]) {
    const e=state.evaluations[0];$('coach-title').textContent=e.terminal?'وضعية منتهية':'قراءة الوضعية';
    $('coach-text').textContent=e.terminal?'لا توجد نقلة مطلوبة: الوضعية مات أو تعادل.':`أفضل تسلسل يقترحه المحرك عند عمق ${e.depth}. التقييم من منظور الأبيض.`;
    renderVariationOptions(state.game.fens[0],e.pv);return;
  }
  if(!a){$('coach-title').textContent=state.selected?'النقلة دي لسه ما اتحللتش':'خلّينا نفهم المباراة';$('coach-text').textContent=state.selected?'انتظر اكتمال التحليل أو اضغط ابدأ.':'اختار أي نقلة بعد التحليل علشان تشوف تقييمها وأفضل بديل. التقييم الرقمي لصالح الأبيض لو موجب.';$('coach-extra').innerHTML='';return;}
  const m=state.game.moves[i],meta=CLASSES[a.type],best=pvToSan(m.before,state.evaluations[i].pv,1)[0]?.san;
  $('coach-title').textContent=`${m.san} — ${meta.label}`;
  const body=a.type==='best'?'النقلة توافق الاختيار الأول للمحرك في حدود البحث الحالي.':a.type==='forced'?'كان فيه نقلة قانونية واحدة فقط في الوضعية.':a.loss<4?'النقلة حافظت على معظم أفضلية وضعيتك.':`النقلة قلّلت أفضلية ${m.color==='w'?'الأبيض':'الأسود'} بحوالي ${a.loss.toFixed(1)} نقطة مئوية وفق نموذج التقييم.`;
  $('coach-text').textContent=`${body}${best&&a.type!=='best'?` المحرك كان يفضّل ${best}.`:''} عمق ${state.evaluations[i+1].depth || 'نهائي'}.`;
  renderVariationOptions(m.before,state.evaluations[i].pv);
}
function renderVariationOptions(fen,pv) {
  const line=pvToSan(fen,pv);
  if(!line.length){$('coach-extra').innerHTML='';return;}
  $('coach-extra').innerHTML=`<div class="pv-line">${line.map((m,i)=>`<button data-variation-index="${i+1}" class="${state.variation?.index===i+1?'active':''}" title="شاهد التسلسل حتى هذه النقلة">${escape(m.san)}</button>`).join('')}</div><div class="variation-actions"><button class="button ghost" data-show-alternative>↗ شاهد البديل على الرقعة</button>${state.variation?'<button class="button ghost" data-exit-alternative>رجوع للمباراة</button>':''}</div>`;
  $('coach-extra').querySelector('[data-show-alternative]')?.addEventListener('click',()=>showVariation(fen,line,0));
  $('coach-extra').querySelector('[data-exit-alternative]')?.addEventListener('click',()=>{state.variation=null;renderBoard();renderCoach();});
  $('coach-extra').querySelectorAll('[data-variation-index]').forEach(b=>b.addEventListener('click',()=>showVariation(fen,line,Number(b.dataset.variationIndex))));
}
function showVariation(fen,line,index){stopPlayback();state.variation={fen,line,index};renderBoard();renderCoach();}
function select(ply,scroll=true){stopPlayback();state.variation=null;state.selected=Math.max(0,Math.min(state.game.moves.length,ply));renderBoard();renderMoves();renderChart();renderCoach();if(scroll){const list=$('move-list'),active=list.querySelector('.active');if(active){const box=active.getBoundingClientRect(),bounds=list.getBoundingClientRect();if(box.top<bounds.top)list.scrollTop+=box.top-bounds.top;else if(box.bottom>bounds.bottom)list.scrollTop+=box.bottom-bounds.bottom;}}}
function navigate(to){const variation=state.variation,length=variation?variation.line.length:state.game.moves.length,index=variation?variation.index:state.selected;const next=to==='first'?0:to==='last'?length:index+to;if(variation){variation.index=Math.max(0,Math.min(length,next));renderBoard();renderCoach();}else select(next);}
function renderAll(){renderPlayers();renderBoard();renderSummary();renderMoves();renderMoments();renderChart();renderCoach();}
function renderRunState(){
  $('analyze').textContent=state.busy?'■ إيقاف التحليل':state.evaluations.length===state.game.fens.length?'↻ إعادة التحليل':state.game.kind==='position'?'✦ حلّل الوضعية':'✦ ابدأ تحليل المباراة';
  $('analyze').classList.toggle('running',state.busy);$('quality').disabled=state.busy;$('progress-line').hidden=!state.busy;
  $('export').disabled=state.busy||!state.game.moves.length||state.evaluations.length!==state.game.fens.length;
  $('engine-state').innerHTML=`<i></i> ${state.busy?'Stockfish بيحلّل محليًا':'المحرك جاهز للتشغيل'}`;
}
async function analyze(){
  if(state.busy){state.run++;state.engine?.destroy();state.engine=null;state.busy=false;renderRunState();toast('تم إيقاف التحليل. النتائج المكتملة لسه ظاهرة.');return;}
  const run=++state.run;state.busy=true;state.variation=null;state.evaluations=[];state.preset=$('quality').value;updateSummary();renderAll();renderRunState();
  $('progress-text').textContent='جاري تشغيل Stockfish…';$('progress-fill').style.width='0%';
  const engine=state.engine=new LocalEngine();
  try{
    await engine.init();
    for(let i=0;i<state.game.fens.length;i++){
      if(run!==state.run)return;
      const evaluation=await engine.evaluate(state.game.fens[i],state.preset);
      if(run!==state.run)return;
      state.evaluations.push(evaluation);updateSummary();renderSummary();renderMoves();renderChart();renderMoments();renderBoard();renderCoach();
      $('progress-fill').style.width=`${(i+1)/state.game.fens.length*100}%`;
      $('progress-text').textContent=`${i+1} / ${state.game.fens.length} وضعية · عمق ${evaluation.depth} · ${PRESETS[state.preset].label}`;
    }
    if(run!==state.run)return;
    saveGame();state.busy=false;renderRunState();
    const worst=criticalMoments()[0];if(worst)select(worst.i+1);else if(state.game.moves.length)select(state.game.moves.length);
    toast('المراجعة اكتملت ✓ اختار نقلة وشوف قصتها.');
  }catch(e){if(run===state.run&&e.name!=='AbortError')toast(e.message);}
  finally{engine.destroy();if(run===state.run){state.engine=null;state.busy=false;renderRunState();}}
}
function showImport(tab='pgn'){$('import-error').hidden=true;switchImportTab(tab);$('import-dialog').showModal();}
function switchImportTab(tab){document.querySelectorAll('[data-import-tab]').forEach(b=>b.classList.toggle('active',b.dataset.importTab===tab));$('pgn-panel').hidden=tab!=='pgn';$('position-panel').hidden=tab!=='position';}
function importPgn(text,source){try{const g=parsePgn(text);setGame(g,source);$('import-dialog').close();toast('المباراة جاهزة. اضغط ابدأ التحليل.');return true;}catch(e){$('import-error').textContent=e.message;$('import-error').hidden=false;return false;}}
async function readPgnFile(file){if(!file)return;if(file.size>2_000_000)throw new Error('الحد الأقصى للملف ٢ ميجابايت.');const text=await file.text();$('pgn-input').value=text;toast('تم تحميل الملف. اضغط افتح المباراة.');}
function renderLibrary(){const entries=readLibrary();$('library-list').innerHTML=entries.length?entries.map((e,i)=>{let h;try{h=parsePgn(e.pgn).headers;}catch{return ''; }return `<div class="library-entry"><button data-library="${i}"><b>${escape(h.White||'الأبيض')} × ${escape(h.Black||'الأسود')}</b><small>${escape(h.Result)} · ${escape(new Date(e.savedAt).toLocaleDateString('ar-EG'))} · ${escape(PRESETS[e.preset]?.label||'متوازن')}</small></button><button class="icon-button" data-delete="${i}" aria-label="حذف المراجعة" title="حذف من هذا المتصفح">×</button></div>`;}).join(''):'<p class="empty-state">أول مراجعة ليك هتتحفظ هنا بعد اكتمال التحليل.</p>';
  $('library-list').querySelectorAll('[data-library]').forEach(b=>b.addEventListener('click',safe(()=>{const e=readLibrary()[Number(b.dataset.library)];if(!e)return;setGame(parsePgn(e.pgn),'مراجعة محفوظة على جهازك',e.evaluations||[]);$('quality').value=e.preset||'balanced';$('library-dialog').close();})));
  $('library-list').querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',()=>{const entries=readLibrary();entries.splice(Number(b.dataset.delete),1);writeLibrary(entries);renderLibrary();}));
}
function download(content,name,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}

// Manual board editor: images stay local and are only a visual reference.
let setupMap={},selectedPiece='wk',referenceUrl=null;
function resetSetup(initial=false){setupMap={};if(initial)for(const row of new Chess().board())for(const p of row)if(p)setupMap[p.square]=p.color+p.type;renderSetup();}
function renderSetup(){let html='';for(let r=8;r>=1;r--)for(const f of 'abcdefgh'){const sq=f+r,p=setupMap[sq];html+=`<button type="button" class="square${(f.charCodeAt(0)+r)%2===0?' dark':''}" data-setup-square="${sq}" aria-label="${sq}${p?' '+(p[0]==='w'?'أبيض ':'أسود ')+PIECE_NAMES[p[1]]:''}">${p?pieceSvg(p[1],p[0]):''}</button>`;}$('setup-board').innerHTML=html;$('setup-board').querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{if(selectedPiece==='erase')delete setupMap[b.dataset.setupSquare];else setupMap[b.dataset.setupSquare]=selectedPiece;renderSetup();}));}
function renderPalette(){$('piece-palette').innerHTML=['w','b'].flatMap(c=>['k','q','r','b','n','p'].map(t=>`<button class="${selectedPiece===c+t?'selected':''}" data-piece="${c+t}" title="${c==='w'?'أبيض':'أسود'} ${PIECE_NAMES[t]}" aria-label="${c==='w'?'أبيض':'أسود'} ${PIECE_NAMES[t]}">${pieceSvg(t,c)}</button>`)).join('')+'<button data-piece="erase" aria-label="ممحاة" title="ممحاة">×</button>';$('piece-palette').querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{selectedPiece=b.dataset.piece;renderPalette();}));}
function generateFen(){const rows=[];for(let r=8;r>=1;r--){let row='',empty=0;for(const f of 'abcdefgh'){const p=setupMap[f+r];if(!p){empty++;continue;}if(empty){row+=empty;empty=0;}row+=p[0]==='w'?p[1].toUpperCase():p[1];}if(empty)row+=empty;rows.push(row);}return `${rows.join('/')} ${$('setup-turn').value} ${$('setup-castling').value.trim()||'-'} ${$('setup-ep').value.trim()||'-'} 0 1`;}

$('import-open').addEventListener('click',()=>showImport());
$('review-nav').addEventListener('click',()=>window.scrollTo({top:0,behavior:'smooth'}));
document.querySelectorAll('.close-dialog').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
document.querySelectorAll('[data-import-tab]').forEach(b=>b.addEventListener('click',()=>switchImportTab(b.dataset.importTab)));
$('load-pgn').addEventListener('click',()=>importPgn($('pgn-input').value,'ملف PGN محلي · تحليل على جهازك'));
$('load-demo').addEventListener('click',()=>{importPgn(DEMO,'مباراة تجريبية · مباراة الأوبرا، 1858');});
$('pgn-file').addEventListener('change',safe(e=>readPgnFile(e.target.files[0])));
for(const event of ['dragover','dragenter'])$('dropzone').addEventListener(event,e=>{e.preventDefault();$('dropzone').classList.add('dragging');});
for(const event of ['dragleave','drop'])$('dropzone').addEventListener(event,e=>{e.preventDefault();$('dropzone').classList.remove('dragging');if(event==='drop')safe(readPgnFile)(e.dataTransfer.files[0]);});
$('analyze').addEventListener('click',safe(analyze));
$('flip').addEventListener('click',()=>{state.flipped=!state.flipped;renderPlayers();renderBoard();});
for(const [id,value] of [['first','first'],['prev',-1],['next',1],['last','last']])$(id).addEventListener('click',()=>{stopPlayback();navigate(value);});
$('play').addEventListener('click',()=>{if(playTimer){stopPlayback();return;}const length=state.variation?state.variation.line.length:state.game.moves.length,index=state.variation?state.variation.index:state.selected;if(index===length)navigate('first');const tick=()=>{const variation=state.variation;if(variation){variation.index++;renderBoard();renderCoach();if(variation.index>=variation.line.length)stopPlayback();}else{state.selected++;renderBoard();renderMoves();renderCoach();renderChart();if(state.selected>=state.game.moves.length)stopPlayback();}};playTimer=setInterval(tick,900);$('play').textContent='Ⅱ';$('play').setAttribute('aria-label','إيقاف التشغيل');});
document.addEventListener('keydown',e=>{if(document.querySelector('dialog[open]')||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();stopPlayback();navigate(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:e.key==='Home'?'first':'last');}});
for(const id of ['move-list','moments'])$(id).addEventListener('click',e=>{const b=e.target.closest('[data-ply]');if(b)select(Number(b.dataset.ply),false);});
function switchReportTab(moves){$('moves-tab').classList.toggle('active',moves);$('moments-tab').classList.toggle('active',!moves);$('moves-tab').setAttribute('aria-selected',String(moves));$('moments-tab').setAttribute('aria-selected',String(!moves));$('move-list').hidden=!moves;$('moments').hidden=moves;}
$('moves-tab').addEventListener('click',()=>switchReportTab(true));$('moments-tab').addEventListener('click',()=>switchReportTab(false));
$('eval-chart').addEventListener('click',e=>{const rect=$('eval-chart').getBoundingClientRect();select(Math.round(Math.max(0,Math.min(1,((e.clientX-rect.left)/rect.width*620-8)/604))*(state.game.fens.length-1)));});
$('library-open').addEventListener('click',()=>{renderLibrary();$('library-dialog').showModal();});
$('help-open').addEventListener('click',()=>$('help-dialog').showModal());
$('export').addEventListener('click',safe(()=>download(annotatedPgn(state.game,state.evaluations),'naqla-review.pgn','application/x-chess-pgn;charset=utf-8')));
$('clear-setup').addEventListener('click',()=>resetSetup());$('initial-setup').addEventListener('click',()=>resetSetup(true));
$('generate-fen').addEventListener('click',()=>{$('fen-input').value=generateFen();toast('تم توليد FEN من الرقعة.');});
$('load-fen').addEventListener('click',()=>{try{const fen=parsePosition($('fen-input').value);setGame({kind:'position',pgn:'',headers:{White:'وضعية تدريب',Black:'تحليل محلي',Result:'*'},moves:[],fens:[fen],result:'*'},'وضعية FEN · ترتيب يدوي أو نص مستورد');$('import-dialog').close();safe(analyze)();}catch(e){$('import-error').textContent=e.message;$('import-error').hidden=false;}});
$('image-file').addEventListener('change',safe(e=>{const file=e.target.files[0];if(!file)return;if(file.size>12_000_000)throw new Error('حجم الصورة يجب أن يكون أقل من ١٢ ميجابايت.');if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('اختار صورة PNG أو JPG أو WebP.');if(referenceUrl)URL.revokeObjectURL(referenceUrl);referenceUrl=URL.createObjectURL(file);$('reference-image').src=referenceUrl;$('reference-image').hidden=false;toast('الصورة ظهرت كمرجع. رتّب القطع يدويًا ثم حوّل إلى FEN.');}));
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install-app').hidden=false;});
$('install-app').addEventListener('click',safe(async()=>{if(!installPrompt)return;await installPrompt.prompt();installPrompt=null;$('install-app').hidden=true;}));
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPlayback();});

resetSetup(true);renderPalette();$('library-count').textContent=readLibrary().length;
setGame(parsePgn(DEMO),'مباراة تجريبية · مباراة الأوبرا، 1858');
if(isExtension){
  $('extension-import').hidden=false;
  chrome.storage.local.get({autoOpen:true}).then(v=>$('auto-open').checked=v.autoOpen);
  $('auto-open').addEventListener('change',()=>chrome.storage.local.set({autoOpen:$('auto-open').checked}));
  const loadCapture=async id=>{const v=await chrome.runtime.sendMessage({type:'GET_CAPTURE',id});if(v?.pgn){setGame(parsePgn(v.pgn),'تم التقاط المباراة بعد نهايتها من Chess.com');$('import-dialog').close();await analyze();}else toast('لا توجد مباراة ملتقطة. افتح PGN من مشاركة مباراة منتهية أو استورده يدويًا.');};
  $('latest-game').addEventListener('click',safe(()=>loadCapture()));
  const id=new URLSearchParams(location.search).get('import');if(id)safe(()=>loadCapture(id))();
} else if('serviceWorker' in navigator && ['https:','http:'].includes(location.protocol)){
  navigator.serviceWorker.register('./sw.js').catch(()=>toast('تعذّر تجهيز الاستخدام دون اتصال. التحليل الحالي متاح.'));
}

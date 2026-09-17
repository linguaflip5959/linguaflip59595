'use strict';
/* ============================================================
   САД СЛОВ — Word Search · финальная сборка
   Слои: данные (S, S.G) → геометрия (layoutBoard) → проекция
   (renderBoard / drawStrokes / updHints / applyWordlist)

   Подсказки: у каждого сада СВОИ заряды — «Буква» ×3 и «Проявить» ×2.
   Реклама в окне победы даёт +2 к остатку «Проявить» (к текущему,
   сколько бы там ни было) — итог переносится в следующий сад.

   Эффекты: найденное слово — салютик ВСЕГДА из центра поля
   (горизонталь/2, вертикаль/2), только внутри рамки доски;
   победа — «дождь» лепестков на весь экран, идёт ПОВЕРХ окна
   победы (z-index #fx = 90 в css), пока окно открыто (макс. 18 с).
   Замок поворота — чистым CSS, финальный media в style.css.
   ============================================================ */

/* ---------- хранилище: localStorage / VK Storage ---------- */

/* VK-мост иногда молчит — не даём ему вешать загрузку игры.
   Возвращает тот же промис, но не дольше чем ms миллисекунд. */
function withTimeout(promise, ms){
  return Promise.race([
    promise,
    new Promise(function(_, rej){ setTimeout(function(){ rej(new Error('timeout')); }, ms); })
  ]);
}

/* ---------- дата для сада дня / стрика (локальная, YYYY-MM-DD) ---------- */
function dayKey(d){
  d = d || new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
/* seed сада дня: детерминированный из даты — у всех игроков одинаковый */
function dailySeed(){
  const k = dayKey(); let h = 0;
  for(let i=0;i<k.length;i++){ h = (h*31 + k.charCodeAt(i))>>>0; }
  return h || 1;
}
/* множитель счёта от серии: +10% за день, максимум ×2 */
function streakMult(){ return 1 + Math.min(S.streak, 10)*0.1; }

const LS = {
  mem:{}, mode:'local', vkb:null,
  async init(){
    try{
      for(let i=0;i<localStorage.length;i++){
        const k = localStorage.key(i);
        if(k && k.indexOf('ws_')===0){
          try{ this.mem[k.slice(3)] = JSON.parse(localStorage.getItem(k)); }catch(e){}
        }
      }
    }catch(e){}
    if(Ads.platform==='vk' && window.vkBridge){
      /* UMD vk-bridge@2: настоящий мост — в vkBridge.default */
      this.vkb = window.vkBridge.default || window.vkBridge;
      this.mode = 'vk';
      try{
        const r = await withTimeout(this.vkb.send('VKWebAppStorageGet',
        { keys:['snd','consent','save','level','revealcarry','tut',
                  'score','streak','lastwinday','dailydone'] }), 3000);
        for(let i=0;i<r.keys.length;i++){
          const kv = r.keys[i];
          if(kv.value){ try{ this.mem[kv.key] = JSON.parse(kv.value); }catch(e){} }
        }
      }catch(e){
        this.mode = 'local';
        console.warn('[LS] VK-хранилище недоступно, сейв в localStorage:', e);
      }
    }
  },
  get(k,d){ return (k in this.mem) ? this.mem[k] : d; },
  set(k,v){
    this.mem[k] = v;
    if(this.mode==='vk' && this.vkb){
      try{
        const p = this.vkb.send('VKWebAppStorageSet', { key:k, value:JSON.stringify(v) });
        if(p && p.catch) p.catch(function(){});
      }catch(e){ /* мост упал — ниже зеркалим в localStorage */ }
    }
    try{ localStorage.setItem('ws_'+k, JSON.stringify(v)); }catch(e){}
  },
  del(k){ this.set(k,''); }
};

/* ---------- утилиты ---------- */
const $ = function(s){ return document.querySelector(s); };
function mulberry(seed){
  let a = seed>>>0;
  return function(){
    a|=0; a = a+0x6D2B79F5|0;
    let t = Math.imul(a^a>>>15, 1|a);
    t = t+Math.imul(t^t>>>7, 61|t)^t;
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
function shuf(arr, rnd){
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){
    const j = (rnd()*(i+1))|0;
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}
function norm(w){ return w.toUpperCase().replace(/Ё/g,'Е'); }

/* ---------- иконки: SVG-кодом, одинаковые на всех платформах ---------- */
const Icons = {
  svg(inner){
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '+
      'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+
      inner+'</svg>';
  },
  soundOn(){
    return this.svg('<path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none"/>'+
      '<path d="M16.5 8.8a4.6 4.6 0 0 1 0 6.4"/><path d="M19.2 6.4a8.2 8.2 0 0 1 0 11.2"/>');
  },
  soundOff(){
    return this.svg('<path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none"/>'+
      '<path d="M17 9.5l5 5M22 9.5l-5 5"/>');
  },
    shuffle(){
    return this.svg('<path d="M16 3h5v5"/><path d="M4 20 21 3"/>'+
      '<path d="M21 16v5h-5"/><path d="M15 15 21 21"/>'+
      '<path d="M4 4 9 9"/>');
  },
  letter(){
    return this.svg('<path d="M6.5 18 12 4.5 17.5 18"/><path d="M8.6 13.4h6.8"/>'+
      '<path d="M19.5 3v4M17.5 5h4"/>');
  },
  eye(){
    return this.svg('<path d="M2.5 12S6 6.2 12 6.2 21.5 12 21.5 12 18 17.8 12 17.8 2.5 12 2.5 12z"/>'+
      '<circle cx="12" cy="12" r="2.7" fill="currentColor" stroke="none"/>');
  },
  list(){
    return this.svg('<path d="M9 6h12M9 12h12M9 18h12"/>'+
      '<circle cx="4.5" cy="6" r="1.4" fill="currentColor" stroke="none"/>'+
      '<circle cx="4.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>'+
      '<circle cx="4.5" cy="18" r="1.4" fill="currentColor" stroke="none"/>');
  },
  help(){
    return this.svg('<circle cx="12" cy="12" r="9.2"/>'+
      '<path d="M9.4 9.3a2.7 2.7 0 1 1 3.6 2.55c-.85.32-1 .95-1 1.85"/>'+
      '<circle cx="12" cy="16.9" r="1.15" fill="currentColor" stroke="none"/>');
  },
  play(){
    return this.svg('<path d="M8.2 5.4v13.2L19.2 12z" fill="currentColor" stroke="none"/>');
  },
    calendar(){
    return this.svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/>'+
      '<path d="M3.5 9.5h17M8 3v4M16 3v4"/>');
  }
};

function renderSound(){
  const b = $('#btnSound');
  b.innerHTML = S.soundOn ? Icons.soundOn() : Icons.soundOff();
  b.classList.toggle('off', !S.soundOn);
}

function mountIcons(){
  const set  = function(id, name){ const el = document.getElementById(id); if(el) el.innerHTML = Icons[name](); };
  const into = function(id, name){ const el = document.querySelector('#'+id+' .ico'); if(el) el.innerHTML = Icons[name](); };
  set('btnRestart','shuffle');
  set('btnHelp','help');
  into('btnLetter','letter');
  into('btnReveal','eye');
  into('btnWords','list');
  into('btnWatch','play');       /* .ico внутри кнопки, текст не трогаем */
  into('btnDouble','play');
  into('btnWordsWatch','play');
  into('btnDaily','calendar');
  set('bdLetter','play');        /* ▶ на бейдже «заряды кончились» */
  set('bdReveal','play');
  renderSound();
}

/* ---------- сложности и справочники ---------- */
const DIFFS = {
  zen:{ n:8,  count:9,  dirs:3 },
  wa: { n:10, count:14,  dirs:5 },
  chi:{ n:12, count:16, dirs:8 },
  daily:{ n:14, count:18, dirs:3 }   /* сад дня: плотнее zen, дружелюбнее wa */
};
const DIRS = [[0,1],[1,0],[1,1],[1,-1],[-1,1],[-1,-1],[-1,0],[0,-1]];
const PAL  = ['#7d8f6f','#d99a9a','#c98d4f','#4e6e5d','#b3543f','#a8926a','#8fa08a','#c4a48a'];
const FREQ = 'ОАЕИНРСТВКЛМПДУЯЫЗЬБГЧЙХЖШЮЦЩЭФЪ';

/* ---------- генератор уровней (детерминированный, по seed) ---------- */
function canPlace(g,w,r0,c0,dr,dc){
  for(let i=0;i<w.length;i++){
    const ch = g[r0+dr*i][c0+dc*i];
    if(ch && ch!==w[i]) return false;
  }
  return true;
}
function tryBuild(diffKey, seed, minCount){
  const D = DIFFS[diffKey], n = D.n, rnd = mulberry(seed);
  const theme = WORD_THEMES[(rnd()*WORD_THEMES.length)|0];
  const cand = shuf(theme.words.map(norm).filter(function(w){ return w.length>=4 && w.length<=n; }), rnd);
  const g = [];
  for(let r=0;r<n;r++){ const row=[]; for(let c=0;c<n;c++) row.push(null); g.push(row); }
  const placed = [];
  for(const w of cand){
    if(placed.length>=D.count) break;
    const dirs = DIRS.slice(0, D.dirs);
    for(let a=0;a<250;a++){
      const d = dirs[(rnd()*dirs.length)|0];
      const dr = d[0], dc = d[1];
      const r0 = (rnd()*n)|0, c0 = (rnd()*n)|0;
      const re = r0+dr*(w.length-1), ce = c0+dc*(w.length-1);
      if(re<0||re>=n||ce<0||ce>=n) continue;
      if(!canPlace(g,w,r0,c0,dr,dc)) continue;
      const cells = [];
      for(let i=0;i<w.length;i++){
        const r = r0+dr*i, c = c0+dc*i;
        g[r][c] = w[i]; cells.push([r,c]);
      }
      placed.push({ w:w, cells:cells, found:false });
      break;
    }
  }
  if(placed.length < (minCount!=null ? minCount : D.count)) return null;
  const pool = placed.map(function(p){ return p.w; }).join('');
  for(let r=0;r<n;r++) for(let c=0;c<n;c++){
    if(!g[r][c]) g[r][c] = rnd()<.5 ? pool[(rnd()*pool.length)|0] : FREQ[(rnd()*FREQ.length)|0];
  }
  for(let i=0;i<placed.length;i++) placed[i].color = PAL[i%PAL.length];
  return { n:n, grid:g, words:placed, theme:theme };
}
function buildLevel(diffKey, seed){
  for(let t=0;t<60;t++){
    const s = (seed + t*7919)>>>0;
    const r = tryBuild(diffKey, s);
    if(r){ r.seed = s; return r; }
  }
  /* аварийный путь: seed упорно не укладывает полный набор —
     снижаем требуемое число слов и пробуем другие seed */
  const cnt = DIFFS[diffKey].count;
  for(let m=cnt-1; m>=3; m--){
    for(let t=0;t<15;t++){
      const s = (seed + t*7919 + m*104729)>>>0;
      const r = tryBuild(diffKey, s, m);
      if(r){ r.seed = s; return r; }
    }
  }
  /* последний рубеж: маленький сад из лёгкого режима */
  const last = tryBuild('zen', (seed ^ 0x51ED)>>>0, 3);
  if(last){ last.seed = (seed ^ 0x51ED)>>>0; return last; }
  return null;   /* достижимо только если words.js совсем пустой */
}

/* ---------- звук (WebAudio, без файлов) ---------- */
const Snd = {
  ctx:null,
  ensure(){
    if(!this.ctx){ try{ this.ctx = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} }
    if(this.ctx && this.ctx.state==='suspended') this.ctx.resume();
  },
  t(f, delay, dur, g){
    if(!S.soundOn || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), ga = this.ctx.createGain();
    o.type='sine'; o.frequency.value=f;
    ga.gain.setValueAtTime(.0001,t0);
    ga.gain.exponentialRampToValueAtTime(g,t0+.02);
    ga.gain.exponentialRampToValueAtTime(.0001,t0+dur);
    o.connect(ga); ga.connect(this.ctx.destination);
    o.start(t0); o.stop(t0+dur+.05);
  },
  click(){ this.t(1230,0,.055,.06); this.t(820,.012,.05,.04); },  /* короткий «тик» на любую кнопку */
  stone(){ this.t(140,0,.18,.14); this.t(98,.02,.26,.11); },
  find(i){
    const p=[523.25,587.33,659.25,783.99,880]; const f=p[i%p.length];
    this.t(f,0,.5,.17); this.t(f*2,.02,.3,.05);
  },
  win(){ [523.25,659.25,783.99,1046.5].forEach(function(f,i){
    Snd.t(f,i*.12,.7,.15); Snd.t(f/2,i*.12,.7,.06); }); }
};

/* ---------- частицы ----------
   Найденное слово: салютик ВСЕГДА из центра поля — горизонталь/2,
   вертикаль/2. Координаты считаются в системе самого холста, так что
   от того, ГДЕ отмечено слово, эффект не зависит вообще. Обрезка —
   по рамке доски, как страховка.
   Победа: дождь лепестков на весь экран, без обрезки, лепестки мелкие.
   Сам холст #fx лежит ВЫШЕ модалок (z-index 90 в css) — дождь идёт
   поверх окна победы, не размытый.

   Корень старого бага: холст #fx мог быть растянут CSS-ом (например,
   100vh при видимой адресной строке ≠ фактической высоте), и координаты
   съезжали — салют «уезжал» за поле. Теперь геометрия #fx задаётся
   жёстко из JS: position:fixed и точные пиксели.                   */
const FX = {
  parts:[], cv:null, cx:null, dpr:1, zone:null,
  init(){
    this.cv = $('#fx'); if(!this.cv) return;
    this.cx = this.cv.getContext('2d');
    this.zone = document.getElementById('board');   /* рамка поля */
    const self = this;
    /* холст обязан быть ровно вьюпортом: фиксируем геометрию из JS,
       чтобы CSS не мог его растянуть/сдвинуть */
    this.cv.style.position = 'fixed';
    this.cv.style.left = '0';
    this.cv.style.top  = '0';
    this.resize();
    window.addEventListener('resize', function(){ self.resize(); });
    function loop(){ self.step(); requestAnimationFrame(loop); }
    requestAnimationFrame(loop);
  },
  resize(){
    this.dpr = window.devicePixelRatio||1;
    this.cv.style.width  = innerWidth+'px';
    this.cv.style.height = innerHeight+'px';
    this.cv.width  = Math.round(innerWidth*this.dpr);
    this.cv.height = Math.round(innerHeight*this.dpr);
  },
  /* рамка поля в координатах холста */
  zoneRect(){
    if(!this.zone) return null;
    const c = this.zone.getBoundingClientRect(), o = this.cv.getBoundingClientRect();
    return { x: c.left-o.left, y: c.top-o.top-1, w: c.width, h: c.height+2 };
  },
  /* салютик найденного слова — строго из ЦЕНТРА поля: w/2, h/2 */
  burst(color, n){
    const zr = this.zoneRect(); if(!zr) return;
    const x = zr.x + zr.w/2, y = zr.y + zr.h/2;
    for(let i=0;i<n;i++) this.parts.push({
      x:x, y:y,
      vx:(Math.random()-.5)*4, vy:-(Math.random()*4+1), g:.15,
      rot:Math.random()*6.28, vr:(Math.random()-.5)*.3,
      s:3.5+Math.random()*4.5, c:color, a:1, d:.013, full:false
    });
  },
  /* дождь лепестков на весь экран — на победу */
  rain(){
    const cols=['#d99a9a','#e0b0b0','#c98d4f','#7d8f6f']; let k=0;
    const W = innerWidth;
    const self = this;
    const iv = setInterval(function(){
      for(let i=0;i<6;i++) self.parts.push({
        x:Math.random()*W, y:-20, vx:(Math.random()-.5)*1.2,
        vy:1+Math.random()*2, g:.02, rot:Math.random()*6.28,
        vr:(Math.random()-.5)*.15,
        s:3+Math.random()*4,          /* лепестки поменьше */
        c:cols[(Math.random()*4)|0], a:1, d:.006, full:true });
      if(++k>30) clearInterval(iv);
    },60);
  },
  step(){
    const cx=this.cx; if(!cx) return;
    cx.setTransform(this.dpr,0,0,this.dpr,0,0);
    cx.clearRect(0,0,innerWidth,innerHeight);
    const H = innerHeight;
    this.parts = this.parts.filter(function(p){ return p.a>0 && p.y<H+40; });
    for(const p of this.parts){
      p.x+=p.vx; p.y+=p.vy; p.vy+=p.g; p.rot+=p.vr; p.a-=p.d;
    }
    const draw = function(p){
      cx.save(); cx.translate(p.x,p.y); cx.rotate(p.rot);
      cx.globalAlpha=Math.max(p.a,0); cx.fillStyle=p.c;
      cx.beginPath(); cx.ellipse(0,0,p.s,p.s*.62,0,0,6.283); cx.fill();
      cx.restore();
    };
    /* салютики слов — строго в границах поля */
    const zr = this.zoneRect();
    if(zr){
      cx.save(); cx.beginPath(); cx.rect(zr.x, zr.y, zr.w, zr.h); cx.clip();
      for(const p of this.parts) if(!p.full) draw(p);
      cx.restore();
    }else{
      for(const p of this.parts) if(!p.full) draw(p);
    }
    /* дождь победы — на весь экран, без обрезки (и поверх модалок) */
    for(const p of this.parts) if(p.full) draw(p);
  }
};

/* ---------- состояние ---------- */
const S = {
  G:null, diffKey:'zen', sel:null, armed:null, pointerId:null,
  tAcc:0, timerId:null, usedThis:0, levelNo:1, interCount:0,
  chLetter:3, chReveal:2, offerTool:'letter',     /* заряды подсказок текущего сада */
  soundOn:true, hideWords:false, wordsUnlocked:false, quoteI:0, tutDone:false,
  score:0, streak:0, lastWinDay:'', dailyDone:false, dailyMode:false
};
const board=$('#board'), inner=$('#boardInner'), wrap=$('#boardWrap'),
      strokes=$('#strokes'), wordlist=$('#wordlist');
const zoneEl  = document.querySelector('.board-zone');
const quoteEl = document.getElementById('quote');

/* ---------- геометрия: клетка из реального свободного места ---------- */
function currentN(){
  return (S.G && S.G.n) ? S.G.n : (DIFFS[S.diffKey] ? DIFFS[S.diffKey].n : 8);
}
function layoutBoard(){
  const n = currentN();
  const zr = zoneEl.getBoundingClientRect();
  if(zr.height < 40){
    /* зона ещё не отрисована — попробуем на следующем кадре, но не
       чаще пары попыток, чтобы не зациклиться */
    if(!layoutBoard._retry){
      layoutBoard._retry = requestAnimationFrame(function(){ layoutBoard(); });
    }
    return;
  }
  if(layoutBoard._retry){ cancelAnimationFrame(layoutBoard._retry); layoutBoard._retry = 0; }
  const quoteH = quoteEl ? Math.max(quoteEl.offsetHeight, 20) : 20;
  const chrome = 22, gap = 9;
  const availW = zr.width  - chrome - 2;
  const availH = zr.height - chrome - gap - quoteH - 4;
  let cell = Math.floor(Math.min(availW, availH) / n);
  cell = Math.max(18, Math.min(cell, 56));
  board.style.setProperty('--cell', cell + 'px');
  board.style.gridTemplateColumns = 'repeat(' + n + ', var(--cell))';
  board.style.gridAutoRows = 'var(--cell)';
  drawStrokes();
}
function relayout(){ layoutBoard(); }
window.addEventListener('resize', relayout);
if(window.visualViewport) visualViewport.addEventListener('resize', relayout);

/* ---------- построение уровня ---------- */
function startLevel(diffKey, seed, saved){
  /* уходим в сад дня — запоминаем, откуда пришли (пока не перетёрли) */
  const isDaily = (seed != null && seed === dailySeed());
  S.diffKey = diffKey; S.G = null; S.sel = null; S.armed = null;
  stopTimer();
  wrap.classList.add('loading');
  board.replaceChildren();
  wordlist.replaceChildren();
  layoutBoard();                       /* размер под НОВЫЙ n ещё до генерации */
  setTimeout(function(){
    try{
      const g = buildLevel(diffKey, (seed==null) ? ((Math.random()*0x7fffffff)|0) : seed);
      if(!g){ throw new Error('Не удалось собрать сад — проверь js/words.js'); }
      g.diffKey = diffKey; g.done = false; g.foundCount = 0;
      S.G = g; S.tAcc = 0; S.usedThis = 0;
      S._scoreAtStart = S.score;
      S.hideWords = false;
      /* сад дня: флаг по seed; прежнюю сложность запомнила шапка startLevel */
      S.dailyMode = (seed != null && seed === dailySeed());
      $('#btnRestart').classList.toggle('disabled', S.dailyMode);
      S.wordsUnlocked = (diffKey === 'zen');
      /* заряды нового сада: «Буква» ×3; «Проявить» — 2,
         либо остаток+2, если в окне победы смотрели рекламу */
      S.chLetter = 3;
      const carry = LS.get('revealcarry', null);
      S.chReveal = (typeof carry === 'number' && carry > 0) ? carry : 2;
      if(saved){
        S.tAcc = saved.time||0; S.usedThis = saved.used||0; S.levelNo = saved.level||1;
        if(saved.from && DIFFS[saved.from]) S.dailyFrom = saved.from;
        if(saved.unlocked) S.wordsUnlocked = true;
        if(typeof saved.hl === 'number') S.chLetter = saved.hl;   /* заряды из сейва */
        if(typeof saved.hr === 'number') S.chReveal = saved.hr;
      }
      LS.del('revealcarry');           /* перенос израсходован на этот сад */
      LS.set('level', S.levelNo);      /* номер сада переживёт перезапуск */
      renderBoard(); renderChips(); applyWordlist();
      if(saved && saved.found){
        saved.found.forEach(function(i){ const w=g.words[i]; if(w) markWord(w, true); });
      }
      updateStats(); layoutBoard();
      wrap.classList.remove('loading');
      /* двойной пересчёт: сейчас и на следующем кадре, когда браузер
         уже знает финальные размеры зоны (лечит "10×10 в сетке 8×8
         при загрузке с сейва") */
      requestAnimationFrame(function(){ layoutBoard(); });
      setTimeout(function(){ layoutBoard(); }, 120);
      if(!S.readySent){ S.readySent = true; Ads.ready(); }   /* Яндекс: прячем их лоадер */
      startTimer(); saveState();
      if(!S.tutDone && !saved) Tut.start();   /* обучение — только на самом первом саду */
    }catch(e){
      wrap.classList.remove('loading');
      Ads.ready();
    }
  }, 320);
}
function renderBoard(){
  board.className = 'board';
  const fr = document.createDocumentFragment();
  for(let r=0;r<S.G.n;r++) for(let c=0;c<S.G.n;c++){
    const d = document.createElement('div');
    d.className='cell';
    if(c===S.G.n-1) d.classList.add('edge-r');
    if(r===S.G.n-1) d.classList.add('edge-b');
    const v = document.createElement('span');
    v.className='val'; v.textContent=S.G.grid[r][c];
    d.appendChild(v); fr.appendChild(d);
  }
  board.replaceChildren(fr);
}
function renderChips(){
  const fr = document.createDocumentFragment();
  S.G.words.forEach(function(w,i){
    const ch = document.createElement('span');
    ch.className='wchip'; ch.dataset.i=i; ch.textContent=w.w;
    fr.appendChild(ch);
  });
  wordlist.replaceChildren(fr);
}
function applyWordlist(){
  wordlist.classList.toggle('masked', !S.wordsUnlocked || S.hideWords);
  $('#btnWords').classList.toggle('active', !!S.hideWords);
  const bd = document.getElementById('bdWords');
  if(bd) bd.classList.toggle('gone', !!S.wordsUnlocked);
}
function cellEl(p){ return board.children[p[0]*S.G.n + p[1]]; }

/* ---------- линии (canvas жёстко синхронизируется с доской) ---------- */
function drawStrokes(){
  if(!S.G || !board.children.length) return;
  const rc = board.getBoundingClientRect();
  const d  = window.devicePixelRatio||1;
  const W  = Math.max(1, Math.round(rc.width));
  const H  = Math.max(1, Math.round(rc.height));
  strokes.style.width  = W+'px';
  strokes.style.height = H+'px';
  const pw = Math.round(W*d), ph = Math.round(H*d);
  if(strokes.width !== pw || strokes.height !== ph){
    strokes.width = pw; strokes.height = ph;
  }
  const ctx = strokes.getContext('2d');
  ctx.setTransform(d,0,0,d,0,0);
  ctx.clearRect(0,0,W,H);
  const cw = W / S.G.n;
  ctx.lineCap='round'; ctx.lineJoin='round';
  function line(cells, style){
    if(cells.length<2) return;
    ctx.strokeStyle = style; ctx.lineWidth = cw*.5;
    ctx.beginPath();
    ctx.moveTo((cells[0][1]+.5)*cw, (cells[0][0]+.5)*cw);
    const e = cells[cells.length-1];
    ctx.lineTo((e[1]+.5)*cw, (e[0]+.5)*cw);
    ctx.stroke();
  }
  for(const wd of S.G.words) if(wd.found) line(wd.cells, wd.color+'55');
  if(S.sel && S.sel.length>1) line(S.sel, 'rgba(125,143,111,.55)');
}

/* ---------- выделение свайпом ---------- */
function cellAt(e){
  const rc = board.getBoundingClientRect();
  const x = e.clientX-rc.left, y = e.clientY-rc.top;
  if(x<0||y<0||x>=rc.width||y>=rc.height) return null;
  const n = S.G.n;
  return [ Math.min(n-1, (y/rc.height*n)|0), Math.min(n-1, (x/rc.width*n)|0) ];
}
function lineBetween(a,b){
  const r0=a[0],c0=a[1],r1=b[0],c1=b[1];
  const dr=r1-r0, dc=c1-c0;
  if(!(r0===r1 || c0===c1 || Math.abs(dr)===Math.abs(dc))) return null;
  const st=Math.max(Math.abs(dr),Math.abs(dc)),
        sr=Math.sign(dr), sc=Math.sign(dc), cells=[];
  for(let i=0;i<=st;i++) cells.push([r0+sr*i, c0+sc*i]);
  return cells;
}
function paintSel(){
  const old = board.querySelectorAll('.cell.sl,.cell.armed');
  for(const c of old) c.classList.remove('sl','armed');
  if(S.armed) cellEl(S.armed).classList.add('armed');
  if(S.sel) for(const p of S.sel) cellEl(p).classList.add('sl');
  drawStrokes();
}
inner.addEventListener('pointerdown', function(e){
  if(!S.G || S.G.done || wrap.classList.contains('loading')) return;
  e.preventDefault(); Snd.ensure();
  if(Tut.active) Tut.stop();     /* игрок вмешался — демо уступает дорогу */
  const cell = cellAt(e); if(!cell) return;
  S.pointerId = e.pointerId;
  try{ inner.setPointerCapture(e.pointerId); }catch(err){}
  if(S.armed){
    const line = lineBetween(S.armed, cell);
    if(line){ S.sel = line; paintSel(); finishSel(); return; }
  }
  S.armed = null; S.sel = [cell]; paintSel();
});
inner.addEventListener('pointermove', function(e){
  if(e.pointerId!==S.pointerId || !S.sel) return;
  const cell = cellAt(e); if(!cell) return;
  const line = lineBetween(S.sel[0], cell); if(!line) return;
  const last = S.sel[S.sel.length-1], nl = line[line.length-1];
  if(last[0]!==nl[0] || last[1]!==nl[1]){ S.sel = line; paintSel(); }
});
function onUp(e){
  if(e.pointerId!==S.pointerId) return;
  S.pointerId = null; finishSel();
}
inner.addEventListener('pointerup', onUp);
inner.addEventListener('pointercancel', onUp);

function finishSel(){
  if(!S.sel) return;
  if(S.sel.length===1){ S.armed = S.sel[0]; paintSel(); return; }  /* ждём второй тап */
  let str = '';
  for(const p of S.sel) str += S.G.grid[p[0]][p[1]];
  let rev = ''; for(let i=str.length-1;i>=0;i--) rev += str[i];
  const hit = S.G.words.find(function(w){ return !w.found && (w.w===str || w.w===rev); });
  if(hit){ onFound(hit); }
  else{
    board.classList.add('shake'); Snd.stone();
    setTimeout(function(){ board.classList.remove('shake'); }, 380);
  }
  S.sel = null; S.armed = null; paintSel();
}
function onFound(w){
  markWord(w, false);
  addScore(10 * w.w.length);
  Snd.find(S.G.foundCount);
  FX.burst(w.color, 22);   /* салютик — всегда из центра поля */
  rotateQuote(); updateStats(); saveState();
  if(S.G.foundCount === S.G.words.length) win();
}
function addScore(base){
  S.score += Math.round(base * streakMult() * (S.dailyMode && !S.dailyDone ? 2 : 1));
  //$('#stScore').textContent = S.score;   /* если плашки счёта нет — строку см. ниже */
}
function updStreak(){
  const today = dayKey();
  if(S.lastWinDay === today) return;              /* уже побеждали сегодня */
  const y = new Date(); y.setDate(y.getDate()-1);
  S.streak = (S.lastWinDay === dayKey(y)) ? S.streak + 1 : 1;
  S.lastWinDay = today;
  LS.set('streak', S.streak);
  LS.set('lastwinday', S.lastWinDay);
  updStreakUI();
}
function updStreakUI(){
  const el = document.getElementById('stStreak');
  if(el) el.textContent = S.streak > 0 ? String(S.streak) : '—';
  const d = document.getElementById('btnDaily');
  if(d) d.classList.toggle('done', S.dailyDone);
}
function markWord(w, silent){
  w.found = true; S.G.foundCount++;
  for(const p of w.cells) cellEl(p).style.background = w.color+'2b';
  const idx = S.G.words.indexOf(w);
  const chip = wordlist.children[idx];
  if(chip){ chip.classList.add('done'); chip.style.borderColor = w.color; }
}

/* ---------- подсказки: каждому саду — СВОИ заряды ----------
   «Буква» ×3 и «Проявить» ×2. Кнопки независимы: заряды одной
   не тратят другую.                                                */
let hintLock = 0;
function spendTool(kind, apply){
  const now = Date.now();
  if(now - hintLock < 400) return;
  hintLock = now;
  const left = (kind==='letter') ? S.chLetter : S.chReveal;
  if(left > 0){
    if(kind==='letter') S.chLetter--; else S.chReveal--;
    S.usedThis++;
    apply(); updHints(); saveState(); Snd.stone();
    return;
  }
  S.offerTool = kind;      /* ролик даст +1 заряд именно этой подсказке */
  openOffer();
}
function updHints(){
  $('#costLetter').textContent = '×'+S.chLetter;
  $('#costReveal').textContent = '×'+S.chReveal;
  $('#btnLetter').classList.toggle('locked', S.chLetter<=0);
  $('#btnReveal').classList.toggle('locked', S.chReveal<=0);
  $('#bdLetter').classList.toggle('gone', S.chLetter>0);
  $('#bdReveal').classList.toggle('gone', S.chReveal>0);
}
 $('#btnLetter').addEventListener('click', function(){
  if(!S.G || S.G.done) return;
  const w = S.G.words.find(function(x){ return !x.found; }); if(!w) return;
  spendTool('letter', function(){
    const p = w.cells[0]; flash(p[0], p[1], 'hint');
  });
});
 $('#btnReveal').addEventListener('click', function(){
  if(!S.G || S.G.done) return;
  const w = S.G.words.find(function(x){ return !x.found; }); if(!w) return;
  spendTool('reveal', function(){
    for(const p of w.cells) flash(p[0], p[1], 'reveal');
  });
});
function flash(r,c,cls){
  const el = cellEl([r,c]);
  el.classList.remove(cls); void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(function(){ el.classList.remove(cls); }, 2900);
}

/* ---------- обучение на первом саду ----------
   Подсвечиваем реальное слово первого уровня, палец проводит по линии.
   Прогресс не начисляем: демо снимается, слово остаётся для игрока. */
const Tut = {
  active:false, word:null, raf:0, timers:[],
  start(){
    if(S.tutDone || S.G && S.G.done) return;
    const w = S.G && S.G.words.find(function(x){ return !x.found; });
    if(!w) return;
    this.active = true; this.word = w;
    $('#tut').classList.remove('hidden');
    Snd.stone();
    const self = this;
    const t = setTimeout(function(){ self.run(); }, 700);
    this.timers.push(t);
  },
  run(){
    const w = this.word; if(!w) return this.stop();
    const rc = board.getBoundingClientRect(), cw = rc.width/S.G.n;
    const f  = $('#tutFinger');
    const pts = w.cells.map(function(p){
      return [ rc.left + (p[1]+.5)*cw, rc.top + (p[0]+.5)*cw ];
    });
    /* подсветим клетки демо-слова */
    for(const p of w.cells) cellEl(p).classList.add('tutLine');
    f.classList.add('on');
    const D = 380 * pts.length;      /* мс на весь проход */
    const t0 = performance.now();
    const self = this;
    function frame(now){
      const k = Math.min(1, (now-t0)/D);
      /* позиция пальца вдоль ломаной */
      const seg = k*(pts.length-1), i = Math.min(pts.length-2, Math.floor(seg)), fseg = seg-i;
      const x = pts[i][0] + (pts[i+1][0]-pts[i][0])*fseg;
      const y = pts[i][1] + (pts[i+1][1]-pts[i][1])*fseg;
      f.style.left = x+'px'; f.style.top = y+'px';
      /* линия следом: рисуем демо-выделение */
      const upto = Math.max(1, Math.ceil(seg)+1);
      const cells = w.cells.slice(0, upto);
      for(const p of cells) cellEl(p).classList.add('sl');
      if(k < 1){
        self.raf = requestAnimationFrame(frame);
      }else{
        $('#tutTip').textContent = 'Отпускай на последней букве — так находят слова';
        self.timers.push(setTimeout(function(){ self.stop(); }, 1400));
      }
    }
    this.raf = requestAnimationFrame(frame);
  },
  stop(){
    if(!this.active) return;
    this.active = false;
    for(const t of this.timers) clearTimeout(t);
    this.timers = [];
    if(this.raf) cancelAnimationFrame(this.raf);
    $('#tut').classList.add('hidden');
    const f = $('#tutFinger');
    f.classList.remove('on');
    /* снять всё демо-выделение: слово остаётся ненайденным */
    const old = board.querySelectorAll('.cell.sl,.cell.armed,.cell.tutLine');
    for(const c of old) c.classList.remove('sl','armed','tutLine');
    if(this.word){
      $('#tutTip').textContent = 'Веди пальцем по буквам — по прямой линии';
      this.word = null;
    }
  },
  finish(){                      /* прохождение обучения = навсегда */
    this.stop();
    S.tutDone = true;
    LS.set('tut', true);
  }
};
 $('#tutSkip').addEventListener('click', function(){ Tut.finish(); });

/* ---------- оффер рекламы: +1 заряд той подсказке, что кончилась ---------- */
function openOffer(){
  $('#adNote').classList.add('gone');
  $('#offerWhat').textContent = '+1 ' + ((S.offerTool==='reveal') ? '«Проявить»' : '«Буква»');
  $('#mOffer').classList.remove('hidden');
}
 $('#btnWatch').addEventListener('click', function(){
  $('#mOffer').classList.add('hidden');
  const kind = S.offerTool || 'letter';
  Ads.reward('bonus_hints',
    function(){
      if(kind==='letter') S.chLetter += 1; else S.chReveal += 1;
      updHints(); saveState(); Snd.stone();
    },
    function(){
      $('#adNote').classList.remove('gone');
      $('#mOffer').classList.remove('hidden');
    }
  );
});
 $('#btnOfferNo').addEventListener('click', function(){
  $('#mOffer').classList.add('hidden');
});

/* ---------- таймер, статистика ---------- */
function startTimer(){
  stopTimer();
  S.timerId = setInterval(function(){ S.tAcc++; updTime(); }, 1000);
}
function stopTimer(){ if(S.timerId){ clearInterval(S.timerId); S.timerId=null; } }
function updTime(){
  const m=(S.tAcc/60)|0, s=S.tAcc%60;
  $('#stTime').textContent = m+':'+String(s).padStart(2,'0');
}
function updLevel(){
  $('#stLevel').textContent = '№'+S.levelNo;
}
function updateStats(){
  updTime(); updLevel();
  $('#stFound').textContent = S.G ? S.G.foundCount+'/'+S.G.words.length : '—';
  updHints();
}
document.addEventListener('visibilitychange', function(){
  if(document.hidden){
    if(Tut.active) Tut.stop();
    stopTimer();
    if(Snd.ctx && Snd.ctx.state==='running'){   /* звук встанет на паузу */
      try{ Snd.ctx.suspend(); }catch(e){}
      S.soundWasOn = S.soundOn;
    }
  } else {
    if(Snd.ctx && S.soundOn){ try{ Snd.ctx.resume(); }catch(e){} }
    if(S.G && !S.G.done) startTimer();
  }
});
/* ---------- сохранение ---------- */
function saveState(){
  if(!S.G || S.G.done) return;
  LS.set('save', { v:3, daily:S.dailyMode, from:S.dailyFrom||'',
    diff:S.G.diffKey, seed:S.G.seed,
    found:S.G.words.map(function(w,i){ return w.found?i:-1; }).filter(function(i){ return i>=0; }),
    time:S.tAcc, used:S.usedThis, level:S.levelNo, unlocked:S.wordsUnlocked,
    hl:S.chLetter, hr:S.chReveal });
}

/* ---------- победа ---------- */
/* Дождь лепестков идёт ПОВЕРХ окна победы: #fx лежит выше модалок
   (z-index 90 в style.css), поэтому лепестки сыплются прямо над
   карточкой — чётко, без размытия. Подновляем дождь, пока окно
   открыто, и сам затихаем через 18 секунд. */
let winRainIv = null, winRainStop = null;
function startWinRain(){
  stopWinRain();
  winRainIv   = setInterval(function(){ FX.rain(); }, 2600);
  winRainStop = setTimeout(stopWinRain, 18000);
}
function stopWinRain(){
  if(winRainIv){ clearInterval(winRainIv); winRainIv = null; }
  if(winRainStop){ clearTimeout(winRainStop); winRainStop = null; }
}
function win(){
  S.G.done = true; stopTimer(); LS.del('save');
  const stars = S.usedThis===0 ? 3 : (S.usedThis<=2 ? 2 : 1);
  addScore(100 * (stars===3 ? 2 : 1));            /* бонус победы и звёзд */
  updStreak();                                   /* серия растёт только за победу */
  if(S.dailyMode && !S.dailyDone){
    S.dailyDone = true;
    LS.set('dailydone', dayKey());
    updStreakUI();
  }
  if(S.G) S.G.dailyWon = !!S.dailyMode;
  LS.set('score', S.score);
  LS.set('level', S.levelNo+1);        /* номер следующего сада переживёт перезапуск */
  Snd.win(); FX.rain();                /* любимый дождь лепестков — на весь экран */
  setTimeout(function(){
    $('#winTime').textContent  = $('#stTime').textContent;
    $('#winWords').textContent = S.G.words.length+'/'+S.G.words.length;
    $('#winLevel').textContent = S.levelNo;
    $('#winScore').textContent = 'Счёт: +' + (S.score - (S._scoreAtStart||0)) +
      (S.streak ? ' · серия ' + S.streak + ' (×' + streakMult().toFixed(1) + ')' : '');
    $('#winQuote').textContent = QUOTES[(Math.random()*QUOTES.length)|0];
    const st = document.querySelectorAll('#winStars .star');
    for(let i=0;i<st.length;i++) st[i].classList.toggle('on', i<stars);
    const bd = $('#btnDouble');
    if(!bd.dataset.orig) bd.dataset.orig = bd.innerHTML;   /* вернём кнопку к исходному виду */
    bd.innerHTML = bd.dataset.orig;
    bd.disabled = false;
    const lbl = document.getElementById('dblLbl');
    if(lbl) lbl.textContent = 'Получить +2 к «Проявить» ×'+S.chReveal;
    $('#mWin').classList.remove('hidden');
    startWinRain();                    /* лепестки — прямо над окном победы */
  }, 900);
}
/* реклама после сада: +2 к ТЕКУЩЕМУ остатку «Проявить», сколько бы
   там ни было; итог уйдёт с игроком в следующий сад                   */
 $('#btnDouble').addEventListener('click', function(){
  const bd = $('#btnDouble');
  Ads.reward('double',
    function(){
      S.chReveal += 2;
      LS.set('revealcarry', S.chReveal);
      bd.disabled = true;
      const lbl = document.getElementById('dblLbl');
      if(lbl) lbl.textContent = '«Проявить» ×'+S.chReveal+' ✓';
    },
    function(){
      /* реклама не показалась — коротко скажем об этом на самой кнопке */
      const lbl = document.getElementById('dblLbl');
      if(!lbl) return;
      const old = lbl.textContent;
      lbl.textContent = 'Реклама сейчас недоступна';
      setTimeout(function(){ if(!bd.disabled) lbl.textContent = old; }, 1600);
    }
  );
});
  $('#btnNext').addEventListener('click', function(){
  stopWinRain();
  $('#mWin').classList.add('hidden');
  S.levelNo++; S.interCount++;
  /* после сада дня — вернуть игрока на прежнюю сложность */
  const back = (S.G && S.G.dailyWon) ? (S.dailyFrom || 'zen') : S.diffKey;
  const go = function(){
    document.querySelectorAll('.diff').forEach(function(x){ x.classList.remove('active'); });
    const btn = document.querySelector('.diff[data-diff="'+back+'"]');
    if(btn) btn.classList.add('active');
    startLevel(back);
  };
  if(S.interCount % 5 === 0) Ads.interstitial(go); else go();
});
 $('#btnAgain').addEventListener('click', function(){
  stopWinRain();
  $('#mWin').classList.add('hidden');
  startLevel(S.diffKey, S.G.seed);
});

/* ---------- прочие кнопки ---------- */
/* ---------- сад дня: одна попытка, seed общий на дату ---------- */
if(!window.__dailyWired){                 /* защита от двойного присвоения */
  window.__dailyWired = true;
  $('#btnDaily').addEventListener('click', function(e){
    e.stopPropagation();
    if(S.dailyDone || this.classList.contains('done')){   /* сегодня уже собран */
      Snd.stone();
      return;
    }
    startDaily();
  });
}
function startDaily(){
  document.querySelectorAll('.diff').forEach(function(x){ x.classList.remove('active'); });
  document.getElementById('btnDaily').classList.add('active');
  startLevel('daily', dailySeed()); /* флаг dailyMode ставит сам startLevel по seed */
}

document.querySelectorAll('.diff').forEach(function(b){
  if(b.id === 'btnDaily') return;      /* сад дня живёт своим обработчиком */
  b.addEventListener('click', function(){
    document.querySelectorAll('.diff').forEach(function(x){ x.classList.remove('active'); });
    b.classList.add('active');
    startLevel(b.dataset.diff);
  });
});
 /* «Другой сад»: seed не передаём — генератор возьмёт случайный.
   В саду дня кнопка мертва: другой seed сломал бы общий сад. */
 $('#btnRestart').addEventListener('click', function(){
  if(!S.G || S.dailyMode){ if(S.dailyMode) Snd.stone(); return; }
  startLevel(S.diffKey);
});
 $('#btnWords').addEventListener('click', function(){
  if(!S.G || S.G.done) return;
  if(!S.wordsUnlocked){
    $('#mWords').classList.remove('hidden');   /* реклама за список на сложных садах */
    return;
  }
  S.hideWords = !S.hideWords;
  applyWordlist();
});
 $('#btnWordsWatch').addEventListener('click', function(){
  $('#mWords').classList.add('hidden');
  Ads.reward('word_list',
    function(){
      S.wordsUnlocked = true; S.hideWords = false;
      applyWordlist(); saveState(); Snd.stone();
    },
    function(){ /* не посмотрел — список остался скрыт */ }
  );
});
 $('#btnWordsNo').addEventListener('click', function(){
  $('#mWords').classList.add('hidden');
});
 $('#btnHelp').addEventListener('click', function(){ $('#mHelp').classList.remove('hidden'); });
 $('#btnHelpOk').addEventListener('click', function(){ $('#mHelp').classList.add('hidden'); });
 $('#btnSound').addEventListener('click', function(){
  S.soundOn = !S.soundOn;
  LS.set('snd', S.soundOn);
  renderSound();
  if(S.soundOn){ Snd.ensure(); Snd.stone(); }
});

/* ---------- звук нажатия — на ВСЕ кнопки, включая выключатель звука ----------
   Слушаем в фазе захвата: при выключении звука щелчок успевает прозвучать
   (флаг ещё не переключён), при включении обработчик сам играет «камешек». */
document.addEventListener('click', function(e){
  const t = e.target;
  const b = (t && t.closest) ? t.closest('button, .consent-link') : null;
  if(!b || b.disabled) return;
  Snd.ensure();
  Snd.click();
}, true);

/* ---------- цитаты, лепестки фона ---------- */
function rotateQuote(){
  const q = $('#quote'); if(!q) return;
  q.classList.add('fade');
  setTimeout(function(){
    S.quoteI = (S.quoteI+1) % QUOTES.length;
    q.textContent = QUOTES[S.quoteI];
    q.classList.remove('fade');
  }, 600);
}
setInterval(rotateQuote, 30000);
function spawnPetals(){
  const box = $('#petals'); if(!box) return;
  for(let i=0;i<14;i++){
    const p = document.createElement('i');
    p.className = 'petal';
    p.style.left = Math.random()*100+'vw';
    p.style.animationDuration = (9+Math.random()*8)+'s';
    p.style.animationDelay = (-Math.random()*14)+'s';
    p.style.setProperty('--dx', (Math.random()*120-60)+'vw');
    p.style.transform = 'scale('+(0.7+Math.random()*0.8)+')';
    box.appendChild(p);
  }
}

/* ---------- запуск ---------- */
document.addEventListener('pointerdown', function(){ Snd.ensure(); }, { once:true });
window.addEventListener('DOMContentLoaded', async function(){
  mountIcons();
  FX.init(); spawnPetals();
  await Ads.init();
  await LS.init();
  const lang = Ads.lang();
  if(lang) console.log('[Сад Слов] язык игрока по SDK:', lang);
    /* язык игрока от SDK: игра поддерживает только русский (п. 2.14).
     Хук для будущей локализации: сюда же добавлять загрузку переводов. */
  const userLang = Ads.userLang || 'ru';
  const SUPPORTED = ['ru'];
  if(SUPPORTED.indexOf(userLang) === -1){
    console.log('[Сад Слов] язык', userLang, 'не поддержан — резервный: ru');
  }
  S.soundOn = LS.get('snd', true);
  if(typeof S.soundOn !== 'boolean') S.soundOn = true;
  renderSound();
  const lv = LS.get('level', 1);
  S.levelNo = (typeof lv === 'number' && lv >= 1) ? Math.floor(lv) : 1;
  S.tutDone = LS.get('tut', false) === true;
  S.score      = LS.get('score', 0) || 0;
  S.streak     = LS.get('streak', 0) || 0;
  S.lastWinDay = LS.get('lastwinday', '') || '';
  const dd = LS.get('dailydone', '');
  S.dailyDone  = (typeof dd === 'string') && dd === dayKey();
  updStreakUI();
  updateStats();
  if(!LS.get('consent', false)){
    $('#mConsent').classList.remove('hidden');
    $('#btnConsent').addEventListener('click', function(){
      LS.set('consent', true);
      $('#mConsent').classList.add('hidden');
      resume();
    });
  } else{
    resume();
  }
  /* страховка: если что-то выше повисло — через 8с строим сад сами */
  setTimeout(function(){
    if(!S.G && !document.querySelector('.board .cell') &&
       document.getElementById('mConsent').classList.contains('hidden')){
      startLevel('zen');
    }
  }, 8000);
});
function resume(){
  const s = LS.get('save', null);
  if(s && s.diff && DIFFS[s.diff]) startLevel(s.diff, s.seed, s);
  else startLevel('zen');
}
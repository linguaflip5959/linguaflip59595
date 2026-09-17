'use strict';
/* ============================================================
   AdsManager: VK / Яндекс / RuStore / демо.
   - vk-bridge подключён ЛОКАЛЬНО (js/vk-bridge.js в index.html).
     UMD-сборка @2 кладёт настоящий мост в vkBridge.default,
     поэтому нормализуем: VKB = vkBridge.default || vkBridge.
   - live=true → мы на реальной платформе: демо-рекламу НЕ показываем.
   - На время настоящей рекламы глушим звук игры.
   ============================================================ */

function loadScript(src){
  return new Promise(function(res){
    const s = document.createElement('script');
    s.src = src;
    s.onload  = function(){ res(true); };
    s.onerror = function(){ res(false); };
    document.head.appendChild(s);
  });
}

function adTimeout(promise, ms){
  return Promise.race([
    promise,
    new Promise(function(_, rej){ setTimeout(function(){ rej(new Error('timeout')); }, ms); })
  ]);
}

const Ads = {
  platform:'web', ysdk:null, live:false, vkb:null,

  _vkParams(){
    try{
      const p = new URLSearchParams(location.search);
      return p.has('vk_app_id') || p.has('vk_platform') || p.has('sign');
    }catch(e){ return false; }
  },

  async init(){
    try{
      if(this._vkParams()){                          /* ---- VK Mini Apps ---- */
        this.live = true;
        this.platform = 'vk';
        if(window.vkBridge){
          /* @2 UMD: мост = vkBridge.default (см. шапку файла) */
          this.vkb = window.vkBridge.default || window.vkBridge;
          try{ await adTimeout(this.vkb.send('VKWebAppInit'), 2500); }catch(e){
            console.warn('VKWebAppInit не ответил — продолжаем без него');
          }
          try{
            const p = this.vkb.send('VKWebAppSetViewSettings',
              { status_bar_style:'dark', action_bar_color:'#E7DCC6' });
            if(p && p.catch) p.catch(function(){});
          }catch(e){}
          console.log('[Ads] VK: bridge готов');
        }else{
          console.warn('vk-bridge не найден — проверь index.html: <script src="js/vk-bridge.js">');
          this.platform = 'web';
        }
      }
      else if(window.YaGames || /(^|\.)yandex\./.test(location.hostname)){
        this.live = true;
        if(!window.YaGames) await loadScript('/sdk.js');
        if(window.YaGames){
          this.ysdk = await YaGames.init();
          window.ysdk = this.ysdk;
          this.platform = 'yandex';
          /* п. 2.14: автоопределение языка — строго на старте, до игры.
             Игра русскоязычная; читаем lang и подтверждаем поддержку.
             Факт чтения environment.i18n.lang включает индикатор 文. */
          try{
            const lang = this.ysdk.environment && this.ysdk.environment.i18n &&
                         this.ysdk.environment.i18n.lang;
            this.userLang = lang || 'ru';
            console.log('[Ads] язык игрока (SDK):', this.userLang);
          }catch(e){ this.userLang = 'ru'; }
          console.log('[Ads] Яндекс Игры: SDK готов');
        }else{
          console.warn('/sdk.js не загрузился — реклама будет недоступна');
        }
      }
      else if(window.RuStoreBridge){                 /* ---- RuStore ---- */
        this.live = true;
        this.platform = 'rustore';
      }
    }catch(e){ console.warn('Ads init:', e); }
    console.log('Ads platform:', this.platform, this.live ? '(реальная платформа)' : '(локальная отладка)');
  },

  /* «Игра готова» для Яндекса — зовёт game.js, когда сад построен */
  ready(){
    try{
      if(this.platform==='yandex' && this.ysdk &&
         this.ysdk.features && this.ysdk.features.LoadingAPI){
        this.ysdk.features.LoadingAPI.ready();
      }
    }catch(e){}
  },

  /* «играем/не играем» для Яндекса (рекомендация GameplayAPI) */
  gameplay(on){
    try{
      if(this.platform==='yandex' && this.ysdk &&
         this.ysdk.features && this.ysdk.features.GameplayAPI){
        if(on) this.ysdk.features.GameplayAPI.start();
        else   this.ysdk.features.GameplayAPI.stop();
      }
    }catch(e){}
  },
    /* язык игрока по SDK Яндекса (п. 2.14): игра русскоязычная,
     поддерживаем ru и все языки бывшего СССР с кириллицей */
  lang(){
    try{
      if(this.platform==='yandex' && this.ysdk && this.ysdk.environment &&
         this.ysdk.environment.i18n && this.ysdk.environment.i18n.lang){
        return this.ysdk.environment.i18n.lang;
      }
    }catch(e){}
    return null;
  },
  /* глушим звук на время рекламы; настройку игрока не трогаем */
  mute(on){
    try{
      if(typeof Snd === 'undefined' || !Snd.ctx) return;
      if(on) Snd.ctx.suspend();
      else if(typeof S !== 'undefined' && S.soundOn) Snd.ctx.resume();
    }catch(e){}
  },

  /* ---------- видео за вознаграждение ---------- */
  reward(placement, onReward, onFail){
    onFail = onFail || function(){};
    const self = this;
    try{
      if(this.platform==='vk' && this.vkb){
        self.mute(true);
        this.vkb.send('VKWebAppShowNativeAds', { ad_format:'reward' })
          .then(function(r){
            self.mute(false);
            if(r && r.result === false) onFail();   /* VK ролик не показал */
            else onReward();
          })
          .catch(function(){ self.mute(false); onFail(); });
        return;
      }
      if(this.platform==='yandex' && this.ysdk){
        let got = false;
        this.ysdk.adv.showRewardedVideo({ callbacks:{
          onOpen:    function(){ self.mute(true); },
          onRewarded:function(){ got = true; },
          onClose:  function(){ self.mute(false); if(got) onReward(); else onFail(); },
          onError:  function(){ self.mute(false); if(got) onReward(); else onFail(); }
        }});
        return;
      }
    }catch(e){ console.warn('reward error', e); }

    if(this.live) onFail();   /* на реальной платформе демо не показываем */
    else this.demo(onReward);
  },

  /* ---------- межстраничная: продолжение вызывается ВСЕГДА ---------- */
  interstitial(done){
    done = done || function(){};
    const self = this;
    try{
      if(this.platform==='vk' && this.vkb){
        self.mute(true);
        this.vkb.send('VKWebAppShowNativeAds', { ad_format:'interstitial' })
          .catch(function(){})
          .finally(function(){ self.mute(false); done(); });
        return;
      }
      if(this.platform==='yandex' && this.ysdk){
        this.ysdk.adv.showFullscreenAdv({ callbacks:{
          onOpen: function(){ self.mute(true); },
          onClose:function(){ self.mute(false); done(); },
          onError:function(){ self.mute(false); done(); }
        }});
        return;
      }
    }catch(e){ console.warn('interstitial error', e); }
    done();
  },

  /* Демо-ролик 3 сек → награда. Только локальная отладка. */
  demo(onReward){
    const m    = document.getElementById('mFake');
    const t    = document.getElementById('fakeT');
    const ok   = document.getElementById('btnFakeOk');
    const skip = document.getElementById('btnFakeSkip');
    if(!m || !t || !ok || !skip){ onReward(); return; }
    m.classList.remove('hidden');
    let left = 3; t.textContent = left; ok.disabled = true;
    const iv = setInterval(function(){
      left--; t.textContent = Math.max(left, 0);
      if(left <= 0){ clearInterval(iv); ok.disabled = false; }
    }, 1000);
    ok.onclick = function(){ clearInterval(iv); m.classList.add('hidden'); onReward(); };
    skip.onclick = function(){ clearInterval(iv); m.classList.add('hidden'); };
  }
};
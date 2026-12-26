/* share.js — 解盤分享圖卡（一般頁 index.html 與桌遊頁 game.html 共用）
 * 作法：解盤成功後，在解盤文字框右上方出現「分享圖卡」按鈕，
 * 點擊後用 canvas 畫出 1080×1350 圖片（盤象＋四害＋問題＋解盤重點），可下載或直接分享到 LINE / IG。
 * 用法：在頁面 </body> 前加一行 <script src="/share.js"></script> 即可。
 */
(function(){
  'use strict';
  var W = 1080, H = 1350;
  var SERIF = '"Noto Serif TC","Songti TC","PMingLiU","Noto Serif CJK TC",serif';
  var SANS  = '"Noto Sans TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif';
  var C = { bg:'#07070a', surface:'#131319', ink:'#ece5d3', dim:'#8a8577', faint:'#5a564b',
            gold:'#b7924a', goldHi:'#e6c878', goldDim:'#4a3d1f', red:'#b23b2e', orange:'#e0642a', cyan:'#6fadbe' };
  var HALO = { 坎:'#c7c9d1', 坤:'#c99a3f', 震:'#2f8f8a', 巽:'#3f9d5c', 乾:'#c7c9d1', 兌:'#c0392b', 艮:'#c7c9d1', 離:'#9b7bc7' };
  var GUA  = { 坎:'☵', 坤:'☷', 震:'☳', 巽:'☴', 乾:'☰', 兌:'☱', 艮:'☶', 離:'☲' };

  var isGame = function(){ return typeof CATS !== 'undefined'; };

  // 攔截 /api/interpret 的回應，取出 AI 專門輸出的「結論」（頁面本身的程式不用改）
  var lastConclusion = '';
  var _fetch = window.fetch;
  if(_fetch){
    window.fetch = function(input){
      var p = _fetch.apply(this, arguments);
      try{
        var url = String((input && input.url) || input || '');
        if(url.indexOf('/api/interpret') > -1){
          lastConclusion = '';
          p.then(function(r){ return r.clone().json(); })
           .then(function(j){ lastConclusion = (j && j.conclusion) ? String(j.conclusion) : ''; })
           .catch(function(){});
        }
      } catch(e){}
      return p;
    };
  }

  // ---------- 從頁面現有資料整理出要畫的內容 ----------
  function collect(){
    var r = (typeof lastResult !== 'undefined') ? lastResult : null;
    if(!r) return null;
    var q = (document.getElementById('questionInput') || {}).value || '';
    var box = document.getElementById('interpretBox');
    var text = (box ? box.textContent : '').replace(/（本次(為免費使用|已扣 10 點)）\s*$/, '').trim();
    var d = { palace:r.palace, shen:r.shen, star:r.star, door:r.door, question:q.trim(), text:text, conclusion:lastConclusion, tags:[], extra:[] };

    if(isGame() && r.tian){
      d.tian = r.tian.value; d.di = r.di.value; d.tianEmpty = !!r.tian.empty; d.diEmpty = !!r.di.empty;
      d.doorHarm = !!(r.doorCard || r.doorReal);
      var ts = (r.tS && (r.tS.cardState || r.tS.realState)) || null;
      var ds = (r.dS && (r.dS.cardState || r.dS.realState)) || null;
      d.tianState = ts; d.diState = ds;
      var src = function(card, real){ return card && real ? '' : card ? '（牌面）' : '（真實）'; };
      if(d.doorHarm) d.tags.push({ t:'門迫：' + r.door + '門' + src(r.doorCard, r.doorReal), c:C.red });
      var st = function(pos, s, v, e){
        if(e){ d.tags.push({ t:pos + '空無', c:C.dim }); return; }
        if(!s) return;
        var names = { rumu:'入墓', jixing:'擊刑' };
        var cards = [];
        if(s.cardState) cards.push(s.cardState);
        if(s.realState && s.realState !== s.cardState) cards.push(s.realState);
        cards.forEach(function(k){
          var both = (s.cardState === s.realState);
          var suf = both ? '' : (k === s.cardState ? '（牌面）' : '（真實）');
          d.tags.push({ t:pos + names[k] + '：' + v + suf, c: k === 'jixing' ? C.orange : C.cyan });
        });
      };
      st('天干', r.tS, r.tian.value, r.tian.empty);
      st('地干', r.dS, r.di.value, r.di.empty);
      if(r.extra){
        if(r.extra.guide) d.extra.push('引導 ' + r.extra.guide.no + '・' + r.extra.guide.name);
        if(r.extra.aware) d.extra.push('覺察・' + r.extra.aware.topic);
        if(r.extra.oracle) d.extra.push('神諭 ' + r.extra.oracle.no);
      }
      d.mode = '奇門引路・桌遊解盤';
    } else {
      d.tian = r.tianGan.value; d.di = r.diGan.value; d.tianEmpty = !!r.tianGan.empty; d.diEmpty = !!r.diGan.empty;
      d.doorHarm = !!r.doorHarm;
      d.tianState = r.tianJixing ? 'jixing' : r.tianRumu ? 'rumu' : null;
      d.diState = r.diJixing ? 'jixing' : r.diRumu ? 'rumu' : null;
      if(r.doorHarm) d.tags.push({ t:'門迫：' + r.door + '門', c:C.red });
      if(r.tianJixing) d.tags.push({ t:'天干擊刑：' + r.tianGan.value, c:C.orange });
      if(r.diJixing) d.tags.push({ t:'地干擊刑：' + r.diGan.value, c:C.orange });
      if(r.tianRumu) d.tags.push({ t:'天干入墓：' + r.tianGan.value, c:C.cyan });
      if(r.diRumu) d.tags.push({ t:'地干入墓：' + r.diGan.value, c:C.cyan });
      if(d.tianEmpty) d.tags.push({ t:'天干空無', c:C.dim });
      if(d.diEmpty) d.tags.push({ t:'地干空無', c:C.dim });
      d.mode = '奇門遁甲・擲盤占卜';
    }
    if(!d.tags.length) d.tags.push({ t:'盤象平順，無四害', c:C.dim });
    return d;
  }

  // 解盤重點：依可用行數挑「整句」，不在句子中間截斷
  function pickLines(ctx, text, maxW, maxLines){
    var t = text.replace(/\s+/g, ' ').trim();
    var parts = t.match(/[^。！？!?]+[。！？!?]?/g) || [t];
    var out = '', best = [];
    for(var i = 0; i < parts.length; i++){
      var cand = out + parts[i];
      var ls = wrap(ctx, cand, maxW);
      if(ls.length > maxLines){
        if(!out){ // 第一句就太長：硬切並加上刪節號
          best = ls.slice(0, maxLines);
          best[maxLines - 1] = best[maxLines - 1].replace(/.$/, '') + '…';
        }
        return best.length ? best : wrap(ctx, out, maxW);
      }
      out = cand; best = ls;
    }
    return best;
  }

  // ---------- canvas 繪圖工具 ----------
  function wrap(ctx, text, maxW){
    var lines = [], line = '';
    for(var i = 0; i < text.length; i++){
      var ch = text[i];
      if(ctx.measureText(line + ch).width > maxW && line && '，。！？、；：）」』”…,.!?;:)'.indexOf(ch) < 0){
        lines.push(line); line = ch;
      } else line += ch;
    }
    if(line) lines.push(line);
    return lines;
  }
  function rr(ctx, x, y, w, h, r){
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function spaced(ctx, text, cx, y, gap){
    var total = 0, i, ws = [];
    for(i = 0; i < text.length; i++){ var w = ctx.measureText(text[i]).width; ws.push(w); total += w + gap; }
    total -= gap;
    var x = cx - total / 2;
    ctx.textAlign = 'left';
    for(i = 0; i < text.length; i++){ ctx.fillText(text[i], x, y); x += ws[i] + gap; }
    ctx.textAlign = 'center';
  }

  function drawCover(d, pageNo, total){
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    var halo = HALO[d.palace] || C.gold;

    bg(ctx, d);
    pageMark(ctx, pageNo, total);

    // 問題
    ctx.fillStyle = C.dim; ctx.font = '400 22px ' + SANS;
    spaced(ctx, '所　問　之　事', W/2, 182, 6);
    ctx.fillStyle = C.goldHi; ctx.font = '500 40px ' + SERIF;
    var qText = d.question || '誠心默問';
    var qLines = wrap(ctx, qText, 840).slice(0, 2);
    if(wrap(ctx, qText, 840).length > 2) qLines[1] = qLines[1].replace(/.$/, '…');
    qLines.forEach(function(l, i){ ctx.fillText(l, W/2, 240 + i * 54); });
    var qBottom = 240 + (qLines.length - 1) * 54;

    // 卦象
    var boxS = 340, bx = (W - boxS) / 2, by = qBottom + 78;

    // 盤框（外圈光暈）
    ctx.save();
    ctx.shadowColor = halo; ctx.shadowBlur = 70;
    ctx.fillStyle = C.surface; ctx.fillRect(bx, by, boxS, boxS);
    ctx.restore();
    ctx.save();
    ctx.shadowColor = halo; ctx.shadowBlur = 40;
    ctx.strokeStyle = halo; ctx.lineWidth = 2; ctx.strokeRect(bx, by, boxS, boxS);
    ctx.restore();
    ctx.fillStyle = C.surface; ctx.fillRect(bx + 3, by + 3, boxS - 6, boxS - 6);
    // 內光暈
    ctx.save();
    ctx.beginPath(); ctx.rect(bx + 3, by + 3, boxS - 6, boxS - 6); ctx.clip();
    ctx.shadowColor = halo; ctx.shadowBlur = 50; ctx.strokeStyle = halo; ctx.lineWidth = 6;
    ctx.strokeRect(bx - 3, by - 3, boxS + 6, boxS + 6);
    ctx.restore();
    ctx.strokeStyle = halo; ctx.lineWidth = 1.5; ctx.strokeRect(bx + 3, by + 3, boxS - 6, boxS - 6);

    // 盤內五格
    var colL = bx + boxS * 0.30, colR = bx + boxS * 0.70;
    var rowShen = by + 95, rowMid = by + 185, rowBot = by + 275;
    ctx.fillStyle = C.ink; ctx.font = '600 52px ' + SERIF;
    spaced(ctx, d.shen, W/2, rowShen, 14);
    var stemColor = function(s){ return s === 'jixing' ? C.orange : s === 'rumu' ? C.cyan : C.ink; };
    var cell = function(text, x, y, color, empty){
      if(empty){
        ctx.strokeStyle = C.dim; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(x, y - 14, 24, 0, Math.PI * 2); ctx.stroke();
        return;
      }
      ctx.fillStyle = color; ctx.font = '500 48px ' + SERIF; ctx.fillText(text, x, y);
    };
    cell(d.tian, colL, rowMid, stemColor(d.tianState), d.tianEmpty);
    cell(d.star, colR, rowMid, C.ink, false);
    cell(d.di, colL, rowBot, stemColor(d.diState), d.diEmpty);
    cell(d.door + '門', colR, rowBot, d.doorHarm ? C.red : C.ink, false);

    // 宮名
    ctx.fillStyle = halo; ctx.font = '500 34px ' + SERIF;
    ctx.save(); ctx.shadowColor = halo; ctx.shadowBlur = 18;
    spaced(ctx, (GUA[d.palace] || '') + '　' + d.palace + '　宮', W/2, by + boxS + 58, 16);
    ctx.restore();

    // 標籤列（置中、自動換行）
    var ty = by + boxS + 118;
    ctx.font = '500 24px ' + SANS;
    var pills = d.tags.map(function(t){ return { t:t.t, c:t.c, w:ctx.measureText(t.t).width + 44 }; });
    var rows = [[]], rw = 0, gap = 14, maxRow = 900;
    pills.forEach(function(p){
      if(rw + p.w > maxRow && rows[rows.length - 1].length){ rows.push([]); rw = 0; }
      rows[rows.length - 1].push(p); rw += p.w + gap;
    });
    rows.slice(0, 3).forEach(function(row, ri){
      var tot = row.reduce(function(a, p){ return a + p.w + gap; }, -gap);
      var x = (W - tot) / 2, y = ty + ri * 54;
      row.forEach(function(p){
        ctx.strokeStyle = p.c; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.6; rr(ctx, x, y - 30, p.w, 44, 22); ctx.stroke();
        ctx.globalAlpha = 1; ctx.fillStyle = p.c; ctx.textAlign = 'center'; ctx.fillText(p.t, x + p.w / 2, y + 1);
        x += p.w + gap;
      });
    });
    var yAfter = ty + (Math.min(rows.length, 3) - 1) * 54 + 30;

    // 桌遊：引導／覺察／神諭
    if(d.extra.length){
      ctx.fillStyle = C.dim; ctx.font = '400 24px ' + SANS;
      ctx.fillText(d.extra.join('　·　'), W/2, yAfter + 28);
      yAfter += 42;
    }

    // 結論（AI 專門輸出的一句話）＋解盤重點（依剩餘空間挑整句）
    var py = yAfter + 24, panelBottom = H - 168;
    var fs = 29, lh = Math.round(fs * 1.65), innerW = W - 180 - 80;
    var concLines = [];
    if(d.conclusion){
      ctx.font = '500 38px ' + SERIF;
      concLines = wrap(ctx, d.conclusion, innerW).slice(0, 2);
    }
    var headH = concLines.length ? 78 + concLines.length * 54 + 26 : 100;
    ctx.font = '400 ' + fs + 'px ' + SERIF;
    var maxLines = Math.max(concLines.length ? 1 : 2, Math.floor((panelBottom - py - headH - 18) / lh));
    var lines = concLines.length ? [] : pickLines(ctx, d.text, innerW, maxLines);
    var ph = headH + lines.length * lh + (concLines.length ? (lines.length ? 18 : -10) : 0);
    ctx.fillStyle = 'rgba(19,19,25,0.92)'; rr(ctx, 90, py, W - 180, ph, 16); ctx.fill();
    ctx.strokeStyle = concLines.length ? C.goldDim : '#262631'; ctx.lineWidth = 1.5; rr(ctx, 90, py, W - 180, ph, 16); ctx.stroke();
    ctx.fillStyle = C.gold; ctx.font = '500 22px ' + SANS;
    spaced(ctx, concLines.length ? '結　論' : '解　盤　重　點', W/2, py + 42, 6);
    if(concLines.length){
      ctx.fillStyle = C.goldHi; ctx.font = '500 38px ' + SERIF;
      concLines.forEach(function(l, i){ ctx.fillText(l, W/2, py + 98 + i * 54); });
      if(lines.length){ var dy = py + headH - 34; ctx.fillStyle = 'rgba(183,146,74,0.35)'; ctx.fillRect(W/2 - 40, dy, 80, 1.5); }
    }
    ctx.fillStyle = C.ink; ctx.font = '400 ' + fs + 'px ' + SERIF; ctx.textAlign = 'left';
    var textTop = concLines.length ? py + headH + 14 : py + 98;
    lines.forEach(function(l, i){ ctx.fillText(l, 130, textTop + i * lh - 4); });
    ctx.textAlign = 'center';

    footer(ctx);
    return cv;
  }

  function bg(ctx, d){
    var halo = HALO[d.palace] || C.gold;
    // 背景
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(W/2, 0, 40, W/2, 0, 900);
    g.addColorStop(0, 'rgba(183,146,74,0.20)'); g.addColorStop(1, 'rgba(183,146,74,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var g2 = ctx.createRadialGradient(W/2, H, 40, W/2, H, 800);
    g2.addColorStop(0, 'rgba(70,60,110,0.22)'); g2.addColorStop(1, 'rgba(70,60,110,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    // 外框
    ctx.strokeStyle = C.goldDim; ctx.lineWidth = 2; rr(ctx, 30, 30, W - 60, H - 60, 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(183,146,74,0.25)'; ctx.lineWidth = 1; rr(ctx, 42, 42, W - 84, H - 84, 4); ctx.stroke();

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';

    // 標題
    ctx.fillStyle = C.gold; ctx.font = '500 28px ' + SANS;
    spaced(ctx, d.mode, W/2, 108, 10);
    var lg = ctx.createLinearGradient(W/2 - 60, 0, W/2 + 60, 0);
    lg.addColorStop(0, 'rgba(183,146,74,0)'); lg.addColorStop(0.5, C.gold); lg.addColorStop(1, 'rgba(183,146,74,0)');
    ctx.fillStyle = lg; ctx.fillRect(W/2 - 60, 128, 120, 2);
  }
  function pageMark(ctx, n, total){
    if(!total || total < 2) return;
    ctx.save(); ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.font = '500 26px ' + SANS;
    ctx.fillText(n + ' / ' + total, W - 84, 108); ctx.restore(); ctx.textAlign = 'center';
  }
  function footer(ctx){
    var host = location.host || '';
    ctx.textAlign = 'center';
    ctx.fillStyle = C.goldHi; ctx.font = '500 30px ' + SANS;
    ctx.fillText('擲一盤，問自己的事　' + host, W/2, H - 112);
    ctx.fillStyle = C.dim; ctx.font = '400 21px ' + SANS;
    ctx.fillText('新朋友登入送 5 次免費解盤　·　占卜內容僅供參考與娛樂', W/2, H - 70);
  }

  // 純文字頁：把完整解盤內容分頁
  function paginate(d){
    var tc = document.createElement('canvas').getContext('2d');
    var innerW = W - 180 - 80;
    var py = 330, availH = (H - 168) - py - 70;
    var paras = d.text.split(/\n+/).map(function(p){ return p.trim(); }).filter(Boolean);
    var best = null;
    var sizes = [31, 29, 27, 25];
    for(var si = 0; si < sizes.length; si++){
      var fs = sizes[si], lh = Math.round(fs * 1.7), gapH = Math.round(fs * 0.9);
      tc.font = '400 ' + fs + 'px ' + SERIF;
      var items = [];
      paras.forEach(function(p, i){
        if(i) items.push({ gap:true, h:gapH });
        wrap(tc, p, innerW).forEach(function(l){ items.push({ t:l, h:lh }); });
      });
      var total = items.reduce(function(a, it){ return a + it.h; }, 0);
      var n = Math.max(1, Math.ceil(total / availH));
      var cap = Math.min(availH, total / n + lh * 1.5);
      var pages = [[]], cur = 0;
      items.forEach(function(it){
        if(cur + it.h > cap && pages[pages.length - 1].length){ pages.push([]); cur = 0; }
        if(it.gap && !pages[pages.length - 1].length) return; // 頁首不放空行
        pages[pages.length - 1].push(it); cur += it.h;
      });
      if(pages.length > n) { // 平均切分失敗，改用滿版容量
        pages = [[]]; cur = 0;
        items.forEach(function(it){
          if(cur + it.h > availH && pages[pages.length - 1].length){ pages.push([]); cur = 0; }
          if(it.gap && !pages[pages.length - 1].length) return;
          pages[pages.length - 1].push(it); cur += it.h;
        });
      }
      best = { pages:pages, fs:fs };
      if(pages.length <= 2) break;
    }
    return best;
  }

  function drawText(d, pg, pageNo, total){
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    bg(ctx, d);
    pageMark(ctx, pageNo, total);
    // 標題：問題＋(頁碼)
    ctx.textAlign = 'center';
    ctx.fillStyle = C.goldHi; ctx.font = '500 38px ' + SERIF;
    var mark = '（' + pageNo + '/' + total + '）';
    var tl = wrap(ctx, d.question || '誠心默問', 840).slice(0, 2);
    if(ctx.measureText(tl[tl.length - 1] + mark).width <= 900) tl[tl.length - 1] += mark;
    else tl.push(mark);
    tl.forEach(function(l, i){ ctx.fillText(l, W/2, 200 + i * 52); });
    var py = 200 + (tl.length - 1) * 52 + 50;
    var pb = H - 168;
    ctx.fillStyle = 'rgba(19,19,25,0.92)'; rr(ctx, 90, py, W - 180, pb - py, 16); ctx.fill();
    ctx.strokeStyle = '#262631'; ctx.lineWidth = 1.5; rr(ctx, 90, py, W - 180, pb - py, 16); ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = C.ink;
    ctx.font = '400 ' + pg.fs + 'px ' + SERIF;
    var y = py + 36 + pg.fs;
    pg.items.forEach(function(it){
      if(!it.gap) ctx.fillText(it.t, 130, y - Math.round(pg.fs * 0.35));
      y += it.h;
    });
    if(pageNo < total){
      ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.font = '400 22px ' + SANS;
      ctx.fillText('下一張　▶', W - 120, pb - 22);
    }
    footer(ctx);
    return cv;
  }

  function buildCards(d){
    var pg = paginate(d);
    var total = 1 + pg.pages.length;
    var cards = [drawCover(d, 1, total)];
    pg.pages.forEach(function(items, i){
      cards.push(drawText(d, { items:items, fs:pg.fs }, i + 2, total));
    });
    return cards;
  }

  // ---------- 介面 ----------
  function css(){
    if(document.getElementById('qs-style')) return;
    var s = document.createElement('style'); s.id = 'qs-style';
    s.textContent =
      '.qs-row{max-width:520px;margin:22px auto -14px;text-align:right;display:none}' +
      '.qs-row.show{display:block}' +
      '.qs-btn{background:transparent;color:#b7924a;border:1px solid #4a3d1f;border-radius:999px;padding:6px 16px;font-size:12px;letter-spacing:.12em;cursor:pointer;font-family:inherit}' +
      '.qs-btn:hover{background:rgba(183,146,74,.1);border-color:#b7924a}' +
      '.qs-mask{position:fixed;inset:0;background:rgba(5,5,8,.97);z-index:9999;display:none;align-items:center;justify-content:center;flex-direction:column;gap:14px;padding:16px;overflow:auto}' +
      '.qs-mask.show{display:flex}' +
      '.qs-gallery{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;max-width:100vw;padding:4px 8vw;-webkit-overflow-scrolling:touch}' +
      '.qs-item{flex:0 0 auto;scroll-snap-align:center;display:flex;flex-direction:column;align-items:center;gap:8px}' +
      '.qs-img{width:auto;height:min(62vh,560px);max-width:84vw;object-fit:contain;border-radius:6px;box-shadow:0 0 30px rgba(0,0,0,.6)}' +
      '.qs-dl{font-size:12px;color:#b7924a;text-decoration:none;letter-spacing:.1em}' +
      '.qs-actions{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}' +
      '.qs-actions .qs-fb{background:#1877f2;color:#fff}' +
      '.qs-actions button{background:linear-gradient(180deg,#e6c878,#b7924a 70%);color:#14120a;border:none;border-radius:999px;padding:11px 24px;font-size:13.5px;font-weight:700;letter-spacing:.1em;cursor:pointer;font-family:inherit;text-decoration:none}' +
      '.qs-actions .qs-ghost{background:transparent;color:#ece5d3;border:1px solid #4d4a42}' +
      '.qs-tip{font-size:11.5px;color:#8a8577;letter-spacing:.05em;text-align:center}';
    document.head.appendChild(s);
  }

  var row, mask, gallery, shareBtn, fbBtn, dlAllBtn, blobUrls = [], files = [], caption = '';

  function build(){
    var box = document.getElementById('interpretBox');
    if(!box || row) return;
    css();
    row = document.createElement('div'); row.className = 'qs-row';
    row.innerHTML = '<button class="qs-btn" type="button">分享圖卡</button>';
    box.parentNode.insertBefore(row, box);
    row.querySelector('button').addEventListener('click', open);

    mask = document.createElement('div'); mask.className = 'qs-mask';
    mask.innerHTML =
      '<div class="qs-gallery"></div>' +
      '<div class="qs-actions">' +
        '<button class="qs-dlall" type="button">下載全部圖片</button>' +
        '<button class="qs-share" type="button">分享到 LINE／IG</button>' +
        '<button class="qs-fb" type="button">分享到 FB</button>' +
        '<button class="qs-ghost qs-close" type="button">關閉</button>' +
      '</div>' +
      '<div class="qs-tip">左右滑動看每一張；手機也可以長按圖片，選「儲存圖片」</div>';
    document.body.appendChild(mask);
    gallery = mask.querySelector('.qs-gallery');
    shareBtn = mask.querySelector('.qs-share'); dlAllBtn = mask.querySelector('.qs-dlall');
    mask.querySelector('.qs-close').addEventListener('click', close);
    mask.addEventListener('click', function(e){ if(e.target === mask) close(); });
    shareBtn.addEventListener('click', doShare);
    fbBtn = mask.querySelector('.qs-fb');
    fbBtn.addEventListener('click', doFb);
    dlAllBtn.addEventListener('click', downloadAll);
  }

  function close(){ mask.classList.remove('show'); }

  function toBlob(cv){ return new Promise(function(res){ cv.toBlob(res, 'image/png'); }); }

  async function open(){
    var d = collect();
    if(!d) return;
    if(document.fonts && document.fonts.ready){ try{ await document.fonts.ready; }catch(e){} }
    caption = '【奇門解盤】' + (d.question || '誠心默問') + (d.conclusion ? '\n結論：' + d.conclusion : '') +
      '\n\n擲一盤，問問自己的事 👉 ' + location.origin + '\n#奇門遁甲 #占卜 #擲骰占卜';
    var cards = buildCards(d);
    var blobs = await Promise.all(cards.map(toBlob));
    blobUrls.forEach(function(u){ URL.revokeObjectURL(u); });
    blobUrls = []; files = []; gallery.innerHTML = '';
    blobs.forEach(function(blob, i){
      if(!blob) return;
      var url = URL.createObjectURL(blob); blobUrls.push(url);
      files.push(new File([blob], 'qimen-share-' + (i + 1) + '.png', { type:'image/png' }));
      var item = document.createElement('div'); item.className = 'qs-item';
      item.innerHTML = '<img class="qs-img" alt="第 ' + (i + 1) + ' 張"><a class="qs-dl" download="qimen-share-' + (i + 1) + '.png">下載第 ' + (i + 1) + ' 張</a>';
      item.querySelector('img').src = url; item.querySelector('a').href = url;
      gallery.appendChild(item);
    });
    var canFile = navigator.canShare && files.length && navigator.canShare({ files:files });
    shareBtn.style.display = canFile ? '' : 'none';
    dlAllBtn.style.display = files.length > 1 ? '' : 'none';
    gallery.scrollLeft = 0;
    mask.querySelector('.qs-tip').textContent = '左右滑動看每一張；手機也可以長按圖片，選「儲存圖片」';
    mask.classList.add('show');
  }

  async function downloadAll(){
    var links = gallery.querySelectorAll('a.qs-dl');
    for(var i = 0; i < links.length; i++){
      links[i].click();
      await new Promise(function(r){ setTimeout(r, 400); });
    }
  }

  // FB：網頁無法直接把圖片塞進貼文，所以手機走分享選單（選 Facebook），電腦則下載圖片＋開啟 FB 發文頁
  async function doFb(){
    try{ if(navigator.clipboard) await navigator.clipboard.writeText(caption); }catch(e){}
    var canFile = navigator.canShare && files.length && navigator.canShare({ files:files });
    if(canFile){
      try{ await navigator.share({ files:files, title:'我的奇門解盤', text:caption }); return; }
      catch(e){ if(e && e.name === 'AbortError') return; }
    }
    await downloadAll();
    window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(location.origin), '_blank', 'noopener');
    var tip = mask.querySelector('.qs-tip');
    tip.textContent = '圖片已下載、貼文文案已複製。到 Facebook 新貼文選擇剛下載的圖片，文字直接貼上即可。';
  }

  async function doShare(){
    try{
      await navigator.share({ files:files, title:'我的奇門解盤', text:caption });
    } catch(e){ /* 使用者取消分享，不處理 */ }
  }

  // ---------- 監看解盤框：成功後顯示按鈕 ----------
  var OK = /（本次(為免費使用|已扣 10 點)）\s*$/;
  function sync(){
    var box = document.getElementById('interpretBox');
    if(!box) return;
    build();
    var ok = box.classList.contains('show') && OK.test(box.textContent || '');
    row.classList.toggle('show', ok);
  }
  function init(){
    var box = document.getElementById('interpretBox');
    if(!box){ return; }
    build();
    new MutationObserver(sync).observe(box, { childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['class'] });
    sync();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

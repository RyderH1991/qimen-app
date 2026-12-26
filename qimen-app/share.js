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
  var lastConclusion = '', lastRaw = '';
  var _fetch = window.fetch;
  if(_fetch){
    window.fetch = function(input){
      var p = _fetch.apply(this, arguments);
      try{
        var url = String((input && input.url) || input || '');
        if(url.indexOf('/api/interpret') > -1){
          lastConclusion = ''; lastRaw = '';
          p.then(function(r){ return r.clone().json(); })
           .then(function(j){ lastConclusion = (j && j.conclusion) ? String(j.conclusion) : ''; lastRaw = (j && j.interpretation) ? String(j.interpretation) : ''; })
           .catch(function(){});
        }
      } catch(e){}
      return p;
    };
  }


  // 解析 AI 的固定格式：【整體狀態】★★★☆☆ 名稱 / 一兩句結論 / 【重點摘要】・… / 其他段落
  function parseReport(raw){
    var out = { stars:'', stname:'', verdict:'', summary:[], blocks:[], structured:false };
    var lines = String(raw || '').replace(/\*\*/g, '').split(/\n+/).map(function(l){ return l.trim(); }).filter(Boolean);
    var cur = null, secs = [];
    lines.forEach(function(l){
      var m = l.match(/^【(.+?)】\s*(.*)$/);
      if(m){ cur = { h:m[1], lines:[] }; secs.push(cur); if(m[2]) cur.lines.push({ k:'p', t:m[2] }); return; }
      var b = l.match(/^(?:[・•●·]|[-*]\s)\s*(.*)$/);
      if(!cur){ cur = { h:'', lines:[] }; secs.push(cur); }
      cur.lines.push(b ? { k:'b', t:b[1].trim() } : { k:'p', t:l });
    });
    secs.forEach(function(sc){
      if(sc.h === '整體狀態'){
        out.structured = true;
        var first = sc.lines.length && sc.lines[0].k === 'p' ? sc.lines[0].t : '';
        var st = first.match(/^([★☆]{5})\s*(.*)$/);
        if(st){ out.stars = st[1]; out.stname = st[2]; sc.lines.shift(); }
        out.verdict = sc.lines.map(function(x){ return x.t; }).join('');
      } else if(sc.h === '重點摘要'){
        out.structured = true;
        out.summary = sc.lines.map(function(x){ return x.t; });
      } else out.blocks.push(sc);
    });
    if(!out.structured) out.blocks = secs;
    return out;
  }
  function flat(blocks){
    return blocks.map(function(sc){ return sc.lines.map(function(x){ return x.t; }).join('\n'); }).join('\n');
  }

  // ---------- 從頁面現有資料整理出要畫的內容 ----------
  function collect(){
    var r = (typeof lastResult !== 'undefined') ? lastResult : null;
    if(!r) return null;
    var q = (document.getElementById('questionInput') || {}).value || '';
    var box = document.getElementById('interpretBox');
    var raw = lastRaw || (box ? (box.innerText || box.textContent) : '');
    raw = raw.replace(/（本次(為免費使用|已扣 10 點)）\s*$/, '').trim();
    var rep = parseReport(raw);
    var d = { palace:r.palace, shen:r.shen, star:r.star, door:r.door, question:q.trim(), text:flat(rep.blocks),
              blocks:rep.blocks, stars:rep.stars, stname:rep.stname, summary:rep.summary,
              conclusion:rep.verdict || lastConclusion, tags:[], extra:[] };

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

    // 結論面板：星等＋一句結論＋重點摘要（依剩餘空間，只放整條）
    var py = yAfter + 24, panelBottom = H - 168, innerW = W - 180 - 80;
    var parts = [];   // {k, ...}
    var used = 76;    // 標題區
    if(d.stars || d.conclusion){
      if(d.stars){
        parts.push({ k:'stars', t:d.stars + (d.stname ? '　' + d.stname : ''), h:64 }); used += 64;
      }
      if(d.conclusion){
        ctx.font = '500 32px ' + SERIF;
        var vl = pickLines(ctx, d.conclusion, innerW, 3);
        parts.push({ k:'verdict', ls:vl, h:vl.length * 50 + 6 }); used += vl.length * 50 + 6;
      }
      if(d.summary && d.summary.length){
        var fs2 = 27, lh2 = 42, avail = panelBottom - py - used - 40 - 24, got = [], hh = 0;
        ctx.font = '400 ' + fs2 + 'px ' + SERIF;
        for(var i = 0; i < d.summary.length; i++){
          var ls = wrap(ctx, d.summary[i], innerW - 36);
          var need = ls.length * lh2 + 6;
          if(hh + need > avail) break;
          got.push(ls); hh += need;
        }
        if(got.length < d.summary.length) got = [];
        d._sumShown = got.length;
        if(got.length){ parts.push({ k:'sum', items:got, fs:fs2, lh:lh2, h:hh + 40 }); used += hh + 40; }
      }
    } else {
      var fs = 29, lh = Math.round(fs * 1.65);
      ctx.font = '400 ' + fs + 'px ' + SERIF;
      var maxLines = Math.max(2, Math.floor((panelBottom - py - 118) / lh));
      var tl2 = pickLines(ctx, d.text, innerW, maxLines);
      parts.push({ k:'plain', ls:tl2, fs:fs, lh:lh, h:tl2.length * lh }); used += tl2.length * lh;
    }
    var ph = Math.min(used + 28, panelBottom - py);
    ctx.fillStyle = 'rgba(19,19,25,0.92)'; rr(ctx, 90, py, W - 180, ph, 16); ctx.fill();
    ctx.strokeStyle = C.goldDim; ctx.lineWidth = 1.5; rr(ctx, 90, py, W - 180, ph, 16); ctx.stroke();
    ctx.fillStyle = C.gold; ctx.font = '500 22px ' + SANS; ctx.textAlign = 'center';
    spaced(ctx, parts.length && parts[0].k === 'plain' ? '解　盤　重　點' : '結　論', W/2, py + 42, 6);
    var cy = py + 76;
    parts.forEach(function(pt){
      if(pt.k === 'stars'){
        ctx.fillStyle = C.goldHi; ctx.font = '500 42px ' + SERIF; ctx.textAlign = 'center';
        ctx.fillText(pt.t, W/2, cy + 34);
      } else if(pt.k === 'verdict'){
        ctx.fillStyle = C.ink; ctx.font = '500 32px ' + SERIF; ctx.textAlign = 'center';
        pt.ls.forEach(function(l, i){ ctx.fillText(l, W/2, cy + 36 + i * 50); });
      } else if(pt.k === 'sum'){
        ctx.fillStyle = 'rgba(183,146,74,0.35)'; ctx.fillRect(W/2 - 40, cy + 8, 80, 1.5);
        var yy = cy + 40; ctx.textAlign = 'left';
        pt.items.forEach(function(ls){
          ctx.fillStyle = C.gold; ctx.font = '400 ' + pt.fs + 'px ' + SERIF; ctx.fillText('・', 128, yy + pt.lh - 12);
          ctx.fillStyle = C.ink;
          ls.forEach(function(l, i){ ctx.fillText(l, 128 + 36, yy + (i + 1) * pt.lh - 12); });
          yy += ls.length * pt.lh + 6;
        });
        ctx.textAlign = 'center';
      } else {
        ctx.fillStyle = C.ink; ctx.font = '400 ' + pt.fs + 'px ' + SERIF; ctx.textAlign = 'left';
        pt.ls.forEach(function(l, i){ ctx.fillText(l, 130, cy + 24 + i * pt.lh); });
        ctx.textAlign = 'center';
      }
      cy += pt.h;
    });
    ctx.textAlign = 'center';

    footer(ctx, d);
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
  function footer(ctx, d){
    ctx.textAlign = 'center';
    var pub = d && /^\s*[\(（]\s*[A-Za-z]\s*[\)）]/.test(d.question || '');
    ctx.fillStyle = C.dim; ctx.font = '400 24px ' + SANS;
    ctx.fillText('新朋友登入送 5 次免費解盤　·　' + (pub ? '大眾占卜內容僅供參考' : '占卜內容僅供參考與娛樂'), W/2, H - 92);
  }

  // 純文字頁：把完整解盤內容分頁（小標題、條列、段落各有樣式）
  function paginate(d){
    var tc = document.createElement('canvas').getContext('2d');
    var innerW = W - 180 - 80;
    var py = 330, availH = (H - 168) - py - 70;
    var best = null;
    var sizes = [31, 29, 27, 25];
    for(var si = 0; si < sizes.length; si++){
      var fs = sizes[si], lh = Math.round(fs * 1.7), gapH = Math.round(fs * 0.8), ind = Math.round(fs * 1.1);
      var items = [];
      d.blocks.forEach(function(sc){
        if(items.length) items.push({ gap:true, h:gapH });
        if(sc.h){ items.push({ k:'h', t:sc.h, h:Math.round(lh * 1.05) }); }
        sc.lines.forEach(function(ln, li){
          tc.font = '400 ' + fs + 'px ' + SERIF;
          if(ln.k === 'b'){
            wrap(tc, ln.t, innerW - ind).forEach(function(l, i){ items.push({ k:'b', t:l, first:i === 0, ind:ind, h:lh }); });
          } else {
            if(li > 0 && sc.lines[li - 1].k === 'p') items.push({ gap:true, h:Math.round(gapH * 0.6) });
            wrap(tc, ln.t, innerW).forEach(function(l){ items.push({ k:'p', t:l, h:lh }); });
          }
        });
      });
      var total = items.reduce(function(a, it){ return a + it.h; }, 0);
      var n = Math.max(1, Math.ceil(total / availH));
      var cap = Math.min(availH, total / n + lh * 1.5);
      var split = function(limit){
        var pages = [[]], cur = 0;
        items.forEach(function(it){
          var pg = pages[pages.length - 1];
          if(cur + it.h > limit && pg.length){ pages.push([]); cur = 0; pg = pages[pages.length - 1]; }
          if(it.gap && !pg.length) return;
          pg.push(it); cur += it.h;
        });
        // 小標題不放在頁尾：移到下一頁
        for(var i = 0; i < pages.length - 1; i++){
          var pg2 = pages[i];
          while(pg2.length && (pg2[pg2.length - 1].gap || pg2[pg2.length - 1].k === 'h')){
            var it2 = pg2.pop();
            if(it2.k === 'h') pages[i + 1].unshift(it2);
          }
        }
        return pages.filter(function(p){ return p.length; });
      };
      var pages = split(cap);
      if(pages.length > n) pages = split(availH);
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
    ctx.textAlign = 'left';
    var y = py + 36 + pg.fs, base = Math.round(pg.fs * 0.35);
    pg.items.forEach(function(it){
      if(it.k === 'h'){
        ctx.fillStyle = C.goldHi; ctx.font = '600 ' + (pg.fs + 2) + 'px ' + SERIF;
        ctx.fillText(it.t, 130, y - base);
        ctx.fillStyle = 'rgba(183,146,74,0.3)'; ctx.fillRect(130, y - base + 10, W - 260, 1.5);
      } else if(it.k === 'b'){
        ctx.font = '400 ' + pg.fs + 'px ' + SERIF;
        if(it.first){ ctx.fillStyle = C.gold; ctx.fillText('・', 130, y - base); }
        ctx.fillStyle = C.ink; ctx.fillText(it.t, 130 + it.ind, y - base);
      } else if(!it.gap){
        ctx.fillStyle = C.ink; ctx.font = '400 ' + pg.fs + 'px ' + SERIF;
        ctx.fillText(it.t, 130, y - base);
      }
      y += it.h;
    });
    if(pageNo < total){
      ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.font = '400 22px ' + SANS;
      ctx.fillText('下一張　▶', W - 120, pb - 22);
    }
    footer(ctx, d);
    return cv;
  }

  function buildCards(d){
    d._sumShown = 0;
    drawCover(d, 1, 1);   // 先試畫封面，得知重點摘要放得下幾條
    if(d.summary && d.summary.length > d._sumShown){
      d.blocks = [{ h:'重點摘要', lines:d.summary.map(function(t){ return { k:'b', t:t }; }) }].concat(d.blocks);
    }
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
      '.qs-actions .qs-line{background:#06C755;color:#fff}' +
      '.qs-actions .qs-ig{background:linear-gradient(45deg,#f09433,#e6683c 30%,#dc2743 55%,#cc2366 75%,#bc1888);color:#fff}' +
      '.qs-actions button{background:linear-gradient(180deg,#e6c878,#b7924a 70%);color:#14120a;border:none;border-radius:999px;padding:11px 24px;font-size:13.5px;font-weight:700;letter-spacing:.1em;cursor:pointer;font-family:inherit;text-decoration:none}' +
      '.qs-actions .qs-ghost{background:transparent;color:#ece5d3;border:1px solid #4d4a42}' +
      '.qs-tip{font-size:11.5px;color:#8a8577;letter-spacing:.05em;text-align:center}';
    document.head.appendChild(s);
  }

  var row, mask, gallery, shareBtns, fbBtn, dlAllBtn, blobUrls = [], files = [], caption = '';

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
        '<button class="qs-share qs-line" type="button">分享到 LINE</button>' +
        '<button class="qs-share qs-ig" type="button">分享到 Instagram</button>' +
        '<button class="qs-fb" type="button">分享到 FB</button>' +
        '<button class="qs-ghost qs-close" type="button">關閉</button>' +
      '</div>' +
      '<div class="qs-tip">左右滑動看每一張；手機也可以長按圖片，選「儲存圖片」</div>';
    document.body.appendChild(mask);
    gallery = mask.querySelector('.qs-gallery');
    shareBtns = mask.querySelectorAll('.qs-share'); dlAllBtn = mask.querySelector('.qs-dlall');
    mask.querySelector('.qs-close').addEventListener('click', close);
    mask.addEventListener('click', function(e){ if(e.target === mask) close(); });
    shareBtns.forEach(function(b){ b.addEventListener('click', doShare); });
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
    shareBtns.forEach(function(b){ b.style.display = canFile ? '' : 'none'; });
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

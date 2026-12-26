// api/interpret.js
// Vercel Serverless Function：接收前端傳來的盤象資料 + 使用者問題，
// 先確認登入狀態 + 扣點/免費次數，通過後才呼叫 Claude API 做奇門遁甲解盤。
//
// 注意：ANTHROPIC_API_KEY / SUPABASE_SERVICE_ROLE_KEY 都是從 Vercel 的環境變數讀取，
// 絕對不要把金鑰寫死在程式碼裡。

const jwt = require('jsonwebtoken');
const { createClient } = require('@supabase/supabase-js');

const POINTS_PER_USE = 10;

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .filter(Boolean)
      .map((c) => {
        const idx = c.indexOf('=');
        const k = c.slice(0, idx).trim();
        const v = c.slice(idx + 1).trim();
        return [k, decodeURIComponent(v)];
      })
  );
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: '伺服器尚未設定 ANTHROPIC_API_KEY 環境變數' });
    return;
  }

  // ---- 1. 確認登入狀態 ----
  const cookies = parseCookies(req);
  const token = cookies.qimen_session;
  if (!token) {
    res.status(401).json({ error: '請先登入才能使用 AI 解盤', code: 'not_logged_in' });
    return;
  }

  let lineUserId;
  try {
    const payload = jwt.verify(token, process.env.SESSION_JWT_SECRET);
    lineUserId = payload.sub;
  } catch (err) {
    res.status(401).json({ error: '登入已過期，請重新登入', code: 'not_logged_in' });
    return;
  }

  const { question, pan, mode, cards } = req.body || {};
  const isGame = mode === 'game';

  if (!pan || !pan.palace) {
    res.status(400).json({ error: '缺少盤象資料（pan）' });
    return;
  }
  if (isGame && (!cards || !cards.guide || !cards.aware)) {
    res.status(400).json({ error: '缺少桌遊牌卡資料（cards）' });
    return;
  }

  // ---- 2. 檢查免費次數 / 扣點 ----
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data: user, error: fetchError } = await supabase
    .from('app_users')
    .select('points_balance, free_uses_remaining')
    .eq('line_user_id', lineUserId)
    .single();

  if (fetchError || !user) {
    console.error('Fetch user error:', fetchError);
    res.status(500).json({ error: '無法讀取使用者資料，請稍後再試' });
    return;
  }

  const freeEligible = (user.free_uses_remaining || 0) > 0;

  let usedFree = false;
  let newPointsBalance = user.points_balance;
  let newFreeUsesRemaining = user.free_uses_remaining;

  if (freeEligible) {
    // 使用一次免費額度，扣減次數，不扣點
    newFreeUsesRemaining = user.free_uses_remaining - 1;
    const { error: updateError } = await supabase
      .from('app_users')
      .update({ free_uses_remaining: newFreeUsesRemaining })
      .eq('line_user_id', lineUserId);

    if (updateError) {
      console.error('Update free-use count error:', updateError);
      res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
      return;
    }
    usedFree = true;
  } else {
    // 免費額度已用完，檢查點數是否足夠
    if (user.points_balance < POINTS_PER_USE) {
      res.status(402).json({
        error: '免費次數已用完，點數不足，請儲值後再使用',
        code: 'insufficient_points',
        pointsBalance: user.points_balance,
      });
      return;
    }

    newPointsBalance = user.points_balance - POINTS_PER_USE;
    const { error: deductError } = await supabase
      .from('app_users')
      .update({ points_balance: newPointsBalance })
      .eq('line_user_id', lineUserId);

    if (deductError) {
      console.error('Deduct points error:', deductError);
      res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
      return;
    }
  }

  // ---- 3. 組 prompt，呼叫 Claude API ----
  const harmLines = [];
  if (pan.doorHarm) harmLines.push(`${pan.door}門在${pan.palace}宮犯「門迫」`);
  if (pan.tianJixing) harmLines.push(`天盤干「${pan.tianGan}」犯「擊刑」`);
  if (pan.diJixing) harmLines.push(`地盤干「${pan.diGan}」犯「擊刑」`);
  if (pan.tianRumu) harmLines.push(`天盤干「${pan.tianGan}」逢「入墓」`);
  if (pan.diRumu) harmLines.push(`地盤干「${pan.diGan}」逢「入墓」`);
  if (pan.tianEmpty) harmLines.push('天盤干為「空無」');
  if (pan.diEmpty) harmLines.push('地盤干為「空無」');
  const harmText = harmLines.length ? harmLines.join('、') : '此盤無四害，狀態平順';

  // 桌遊模式：牌面與真實奇門四害並列
  const clip = (v, n = 120) => String(v ?? '').slice(0, n);
  let gameHarmText = '牌面與真實奇門皆無四害';
  if (isGame) {
    const arr = Array.isArray(pan.harmSummary) ? pan.harmSummary.slice(0, 10).map((x) => clip(x, 60)) : [];
    if (arr.length) gameHarmText = arr.join('；');
  }


  // ---- 共用：固定結構與看盤方向（內部參考，AI 不會說出來源） ----
  const FORMAT_RULES = `寫作原則：
- 口吻溫暖、療癒，但重點一定要明確，讓沒學過命理的人也看得懂。先講結論，再講原因。
- 每出現一個命理術語，後面立刻用括號加一句白話，例如「門迫（事情推動時容易卡關）」。一段裡不要堆疊多個術語。
- 一定要針對使用者的問題回答，給具體、貼近生活的建議，避免空泛話術。
- 遇到凶象要清楚說明、不迴避，但不恐嚇，並告訴對方可以怎麼做。
- 不要提到任何門派、講義、老師或資料來源，也不要解釋看盤規則本身。
- 不提供化解、改運、開運物品或法事建議。

四害的意思：門迫＝事情有阻力、不易達成；擊刑＝容易受傷、起衝突；入墓＝被困住、施展不開；空無＝虛、尚未成形、能量不足（多半代表時機未到或還沒定）。

狀態分五級（依盤面吉凶客觀判斷，不要一律給好評；有四害時通常不超過三顆星）：
★★★★★ 順勢而上／★★★★☆ 穩中有進／★★★☆☆ 平穩蓄力／★★☆☆☆ 需要留意／★☆☆☆☆ 宜守不宜攻`;

  const TOPIC_GUIDE = `看盤方向（先判斷使用者問的是哪一類，再參考對應的符號意義；不屬於這幾類就依盤象整體解讀）：
- 財運、投資、生意：戊＝本金資產、生門＝利潤、死門＝土地不動產、景門＝行情與曝光、開門＝店面、六合＝合夥人或員工。戊遇四害＝本金受損；生門遇四害＝利潤消失。
- 工作、事業：值符＝公司、制度、上司老闆；開門＝對外拓展；生門＝收益。值符、丙、太陰、九天＝有升遷或貴人提拔之象；壬、癸、九天＝變動、調動。小人看八神：玄武＝造謠、騰蛇＝糾纏、白虎＝正面衝突、太陰＝暗中算計。
- 感情、婚姻：六合＝正緣、太陰＝秘密戀情、玄武＝地下情、休門＝感情互動、丁與乙＝桃花、壬癸＝情慾強、丁＋癸＝肉體吸引；天芮＝感情生病、辛＝犯錯後悔、己＝多情反覆、丙＝爭奪或曝光、丁＝誘惑；值符＝控制型；空無＝心不在、名存實亡。
- 健康、就醫：天芮＝疾病、天心＝西醫、乙＝中醫；值符＝好醫院名醫；騰蛇＝誤診或反覆難好；白虎無四害＝醫術高明、見效快；太陰＝細心醫師、長期照護；開門、丁、辛＝可能開刀。健康問題務必提醒僅供參考，不能取代醫師診斷。
- 考試、學業：值符、九天、太陰、丁＝考運佳；玄武加四害＝粗心失常；九地＝差臨門一腳。天輔＝方法與老師、天芮＝壓力、天心＝理解力、天英＝語言表達。`;

  const gameSystemPrompt = `你是一位精通奇門遁甲的老師，也熟悉「奇門引路」這款桌遊。語氣沉穩、溫和、有洞察，不譁眾取寵。
「奇門引路」把奇門遁甲的宮、門、星、神、天盤干、地盤干當作隱喻語言，玩家走完遊戲後，會拿到各一張牌卡，組成一宮盤象，另外還有一張「引導卡」（一個意象處境加一句引導問句）、一張「覺察卡」（這一局跟玩家有關的人生議題），有時還有一張「神諭卡」。

你會收到：玩家的問題、由牌卡組成的單宮盤象、四害狀態，以及引導卡、覺察卡、神諭卡。
四害狀態有三種情況，請這樣處理：
- 「牌面抽到，且符合真實奇門規則」：此象成立，請明確點出並提醒。
- 「僅牌面抽到，真實奇門規則未構成」：這是玩家這局實際抽到的牌，仍要當作這局的重要提醒來解讀，但不要說成真實奇門的凶象。
- 「牌面未抽到，但真實奇門規則成立」：玩家可能以為這一局沒有四害、事情會很順利，請溫和而清楚地指出，這組盤象在真實奇門中確實存在此害，需要留意。

你的任務：
- 只負責「解讀」，不要重新計算或質疑盤象。
- 一定要針對玩家的問題回答，給出具體、貼近生活的解讀與建議，避免空泛的話術。
- 把盤象（宮、門、星、神、天盤干代表外顯的一面、地盤干代表內在真實的一面）和問題連起來解讀。
- 帶入引導卡的意象與引導問句、覺察卡的議題，讓玩家回頭看自己。引導問句可以原樣引用一次，讓玩家自己思考。
- 若有神諭卡，用它的主旨作為【給你的話】裡的一句提醒或祝福。

${FORMAT_RULES}

${TOPIC_GUIDE}

輸出格式（嚴格遵守，每個小標題獨立一行，用全形【】；條列一律用「・」開頭，不要用粗體或 Markdown）：
【整體狀態】★★★☆☆ 平穩蓄力
（一到兩句話，直接回答玩家的問題）
【重點摘要】
・三點，每點一句
【盤象怎麼說】
（2 段，每段 3～5 句：先說這局的盤象與四害，再連到玩家的問題）
【引導與覺察】
（1 段：引導卡的意象與問句、覺察卡的議題，讓玩家回頭看自己）
【行動建議】
・3～4 點，每點一句，能直接照著做
【給你的話】
（2～3 句溫暖的收尾，有神諭卡就融入它的主旨）
全文約 650～900 字，用繁體中文。`;

  const gameUserPrompt = `【玩家的問題】
${clip(question, 300) || '（玩家未輸入具體問題，請就整體盤象與牌卡做通用解讀）'}

【牌卡組成的盤象】
宮位：${clip(pan.palace, 10)}宮
八神：${clip(pan.shen, 10)}
八星：${clip(pan.star, 10)}
八門：${clip(pan.door, 10)}門
天盤干（外顯的一面）：${clip(pan.tianGan, 10)}
地盤干（內在真實的一面）：${clip(pan.diGan, 10)}
四害狀態：${gameHarmText}

【引導卡】
${clip(cards?.guide?.no, 5)}號「${clip(cards?.guide?.name, 40)}」
意象：${clip(cards?.guide?.desc, 200)}
引導問句：${clip(cards?.guide?.question, 120)}

【覺察卡】
${clip(cards?.aware?.no, 5)}號「${clip(cards?.aware?.topic, 20)}」
引導語：${clip(cards?.aware?.question, 120)}

【神諭卡】
${cards?.oracle ? `${clip(cards.oracle.no, 5)}號「${clip(cards.oracle.title, 60)}」` : '（玩家沒有使用神諭卡）'}

請根據以上內容，針對玩家的問題進行解讀。`;

  const systemPrompt = isGame ? gameSystemPrompt : `你是一位精通奇門遁甲的命理老師，語氣沉穩、專業、溫和，不譁眾取寵。
使用者會提供一組已經排算完成的「單宮盤象」資料（宮位、值符八神、八星、八門、天地盤干、以及是否犯門迫/擊刑/入墓/空無），
以及使用者想問的問題。

你的任務：
- 只負責「解讀」這組盤象資料，不要重新計算或質疑盤象本身是否正確，盤象已經用固定規則精算過。

${FORMAT_RULES}

${TOPIC_GUIDE}

輸出格式（嚴格遵守，每個小標題獨立一行，用全形【】；條列一律用「・」開頭，不要用粗體或 Markdown）：
【整體狀態】★★★☆☆ 平穩蓄力
（一到兩句話，直接回答使用者的問題）
【重點摘要】
・三點，每點一句
【盤象怎麼說】
（1～2 段，每段 3～5 句：盤象與四害代表什麼、和問題的關係）
【行動建議】
・3～4 點，每點一句，能直接照著做
【給你的話】
（2～3 句溫暖的收尾）
全文約 450～650 字，用繁體中文。`;

  const userPrompt = isGame ? gameUserPrompt : `【使用者問題】
${question || '（使用者未輸入具體問題，請就整體盤象做通用解讀）'}

【盤象資料】
宮位：${pan.palace}宮
值符八神：${pan.shen}
八星：${pan.star}
八門：${pan.door}門
天盤干：${pan.tianGan}
地盤干：${pan.diGan}
四害狀態：${harmText}

請根據以上盤象，針對使用者的問題進行解讀。`;

  // ---- 大眾占卜（選項式）：題目開頭是 (A)(B)(C)… 代表發在網路上讓網友選的選項 ----
  const isPublic = !isGame && /^\s*[\(（]\s*[A-Za-z]\s*[\)）]/.test(String(question || ''));
  const PUBLIC_RULES = `

【特別規則：選項式大眾占卜】
這是發布在網路上、讓網友自己挑選的「選項式占卜」。題目開頭的 (A)(B)(C)… 只是選項代號，代表網友自己選了這個選項；這一盤是給「選到這個選項的人」看的個人解讀。
- 一律用第二人稱「你」，解讀這個人在題目主題下的個人狀態：心境、人際、工作、感情、財務、健康、行動建議。
- 嚴禁寫成國運、社會、經濟、股市、政治或全民趨勢。不要出現「大眾」「社會整體」「整體經濟」「市場趨勢」「全民」這類說法，即使題目裡有「大眾占卜」四個字也一樣。
- 題目其餘文字（例如「2027年運勢」）只是主題或時間範圍，請解讀成「選到這個選項的你」在這個主題下會經歷什麼。
- 不要解釋或提到選項代號本身。
- 不同選項的盤象不同，請凸顯這一盤獨有的特質，讓看的人覺得這段話是為自己寫的。`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: isGame ? 2200 : 1600,
        system: systemPrompt + (isPublic ? PUBLIC_RULES : ''),
        messages: [
          { role: 'user', content: userPrompt + (isPublic ? '\n\n（這是選項式大眾占卜，請依特別規則，用「你」的個人角度解讀，不要寫成國運或社會趨勢。）' : '') }
        ]
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('Claude API error:', response.status, errText);
      res.status(502).json({ error: 'AI 服務呼叫失敗，請稍後再試' });
      return;
    }

    const data = await response.json();
    const text = (data.content || [])
      .map((block) => (block.type === 'text' ? block.text : ''))
      .filter(Boolean)
      .join('\n');

    const interpretationText = text || '（AI 未回傳內容，請重新嘗試）';

    // 寫入歷史紀錄（失敗也不影響這次解盤結果照常回傳給使用者）
    const { error: historyError } = await supabase.from('readings').insert({
      line_user_id: lineUserId,
      question: question ? (isGame ? '【桌遊】' + question : question) : (isGame ? '【桌遊】' : null),
      palace: pan.palace,
      shen: pan.shen,
      star: pan.star,
      door: pan.door,
      tian_gan: pan.tianGan,
      di_gan: pan.diGan,
      interpretation: interpretationText,
    });
    if (historyError) {
      console.error('Insert reading history error:', historyError);
    }

    res.status(200).json({
      interpretation: interpretationText,
      usedFree,
      pointsBalance: newPointsBalance,
      freeUsesRemaining: newFreeUsesRemaining,
    });
  } catch (err) {
    console.error('Interpret handler error:', err);
    res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
  }
};

// lib/claude.js：呼叫 Claude API（模型可用 Vercel 環境變數 CHART_MODEL 更換）
const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';

async function callClaude({ system, user, images, maxTokens }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('伺服器尚未設定 ANTHROPIC_API_KEY');
  const content = [];
  (images || []).forEach((img) => content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } }));
  content.push({ type: 'text', text: user });
  const models = [process.env.CHART_MODEL, DEFAULT_MODEL].filter(Boolean);
  let lastErr;
  for (const model of [...new Set(models)]) {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens || 4000, system, messages: [{ role: 'user', content }] }),
    });
    if (resp.ok) {
      const data = await resp.json();
      const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (!text) throw new Error('AI 未回傳內容');
      return text;
    }
    lastErr = new Error(`Claude API ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
    console.error(lastErr.message);
    if (![400, 404].includes(resp.status)) break; // 只有模型名稱錯誤時才改用預設模型重試
  }
  throw lastErr;
}

module.exports = { callClaude };

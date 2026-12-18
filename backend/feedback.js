// LLM 沖煮回饋：把配方、實際注水曲線與使用者的口味感受交給 Claude，回一段改進建議。
//
// 金鑰：backend/.env 裡放 ANTHROPIC_API_KEY=...（.env 不會進 git），
//       或在電腦上先跑 `ant auth login`，SDK 會自己讀到。
// 模型：預設 claude-opus-5-5，可用 CLAUDE_MODEL 換。

const Anthropic = require('@anthropic-ai/sdk');
const { summarizeBrew } = require('./brew-summary');

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

const SYSTEM = `你是手沖咖啡教練，幫使用者看一次沖煮的數據並給改進建議。
資料來自一台 Wi-Fi 咖啡秤：配方（每段注水量與開始時間）、每段實際達標時間、流速、超倒克數、最終水量，以及使用者喝完的感受。
用繁體中文（台灣用語）回答，口語、具體，總長 150 字以內：
1. 一句話總評這次照配方執行得如何（時間、水量準不準）。
2. 指出最值得改的 1～2 點，要引用數據（例如「第 3 段超倒 8 g」「第 1 段流速 12 g/s 偏快」）。
3. 依使用者的口味感受，給一個下次可以調整的變數（研磨、水溫、各段比例、注水速度擇一），說明理由。
不要用 Markdown 標題或表格，可以用短條列。數據不足時直接說明缺什麼，不要編造。`;

let client = null;
const getClient = () => (client ||= new Anthropic());

function buildPrompt(recipe, brew, taste) {
  const summary = summarizeBrew(recipe, brew.curve);
  const meta = ['dose', 'water', 'ratio', 'grind', 'tempC'].filter((k) => recipe[k] !== undefined)
    .map((k) => `${k}: ${recipe[k]}`).join('、');
  return [
    `配方：${recipe.name}${meta ? `（${meta}）` : ''}`,
    recipe.note ? `配方說明：${recipe.note}` : '',
    `配方各段：${JSON.stringify(recipe.steps)}（grams 為該段注水量，wait 為該段開始後幾秒開始下一段）`,
    `實際沖煮整理：${JSON.stringify(summary)}`,
    `使用者口味感受：${taste?.tags?.length ? taste.tags.join('、') : '沒有填'}${taste?.text ? `；補充：${taste.text}` : ''}`,
  ].filter(Boolean).join('\n');
}

class FeedbackError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function brewFeedback(recipe, brew, taste) {
  if (!recipe) throw new FeedbackError(400, '找不到這筆紀錄的配方');
  if (!Array.isArray(brew.curve) || brew.curve.length < 3) throw new FeedbackError(400, '這筆紀錄沒有重量曲線（舊紀錄），重新沖一次再試');

  let res;
  try {
    res = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',  // 安全分類器誤擋時，伺服器自動改用其他模型重跑
      output_config: { effort: 'low' },  // 短回饋不需要深思，回得比較快
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(recipe, brew, taste) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.CredentialsError) throw new FeedbackError(503, '後端沒有設定 Claude API 金鑰：在 backend/.env 加上 ANTHROPIC_API_KEY=...');
    if (e instanceof Anthropic.AuthenticationError) throw new FeedbackError(503, 'Claude API 金鑰無效，檢查 backend/.env 的 ANTHROPIC_API_KEY');
    if (e instanceof Anthropic.RateLimitError) throw new FeedbackError(429, 'Claude API 請求太頻繁，等一下再試');
    if (e instanceof Anthropic.APIConnectionError) throw new FeedbackError(502, '連不上 Claude API，檢查網路');
    if (e instanceof Anthropic.APIError) throw new FeedbackError(502, `Claude API 錯誤 ${e.status ?? ''}：${e.message}`);
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new FeedbackError(502, 'AI 這次沒有回答，換個描述再試一次');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!text) throw new FeedbackError(502, 'AI 沒有回傳內容，再試一次');
  return { text, model: res.model, at: new Date().toISOString() };
}

module.exports = { brewFeedback, buildPrompt, FeedbackError };

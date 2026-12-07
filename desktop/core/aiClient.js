export const AI_PRESETS = {
  deepseek: {
    displayName: 'DeepSeek API',
    defaultBaseURL: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  openai: {
    displayName: 'OpenAI / Codex',
    defaultBaseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  gemini: {
    displayName: 'Gemini (OpenAI 兼容)',
    defaultBaseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
  },
  custom: {
    displayName: '自定义 OpenAI 兼容',
    defaultBaseURL: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
  },
};

export async function organizeMemosWithAI(pendingMemos, aiConfig) {
  if (!pendingMemos || pendingMemos.length === 0) {
    return { updatedCount: 0, message: '暂无待办需要整理', updates: [] };
  }

  const baseURL = String(aiConfig.baseURL || '').trim().replace(/\/+$/, '');
  const apiKey = String(aiConfig.apiKey || '').trim();
  if (aiConfig.provider !== 'custom' && !apiKey) {
    throw new Error('请先在 AI 设置中填写 API Key（或使用 MCP 联动）');
  }

  const nowStr = new Date().toISOString();
  const payload = pendingMemos.map((m) => ({
    id: m.id,
    title: m.title,
    notes: m.notes || '',
    priority: m.priority,
    dueAt: m.dueAt || '',
  }));

  const systemPrompt = [
    `你是用户的个人效率助手。当前时间是 ${nowStr}。`,
    '请根据用户待办事项的紧急程度、重要性和截止时间，重新评估 priority（high/medium/low），并在 notes 中给出简短的一句话行动建议（不超过30字）。如果原标题包含明确时间但 dueAt 为空，请推算并填入 ISO8601 格式的 dueAt；否则保留原 dueAt。',
    '严格返回 JSON 数组，不要包含 markdown 代码块或多余解释，格式：',
    '[{"id":"...","priority":"high|medium|low","notes":"...","dueAt":"ISO8601或空字符串"}]',
  ].join('\n');

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: aiConfig.model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(payload) },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`AI 请求失败 (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI 返回格式无法解析');
  }

  const cleaned = extractJsonArray(content);
  const updates = JSON.parse(cleaned);
  if (!Array.isArray(updates)) {
    throw new Error('AI 返回不是有效的 JSON 数组');
  }
  return {
    updatedCount: updates.length,
    message: '已完成 AI 优先级与行动建议整理',
    updates,
  };
}

function extractJsonArray(text) {
  const trimmed = String(text || '').trim();
  const start = trimmed.indexOf('[');
  const end = trimmed.lastIndexOf(']');
  if (start !== -1 && end !== -1 && start <= end) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

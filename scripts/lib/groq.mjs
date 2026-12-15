/**
 * Shared Groq client (OpenAI-compatible) with free-tier friendly retries.
 */

export function retryAfterSeconds(text) {
  const match = String(text || '').match(/try again in\s+([\d.]+)\s*(ms|s|m)/i);
  if (!match) return 20;
  const value = parseFloat(match[1]);
  const seconds = match[2].toLowerCase() === 'ms' ? value / 1000 : match[2].toLowerCase() === 'm' ? value * 60 : value;
  return Math.min(60, Math.max(2, seconds + 2));
}

export function sleep(seconds) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

export async function callGroq(messages, rules, maxTokensOverride = null) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY is not set');
  const llm = rules.llm;
  const baseUrl = (process.env.GROQ_BASE_URL || llm.baseUrl).replace(/\/$/, '');
  const models = [process.env.GROQ_MODEL || llm.model, ...(llm.fallbackModels || [])]
    .map((m) => String(m || '').trim())
    .filter((m, i, arr) => m && arr.indexOf(m) === i);

  let lastError = null;
  for (const model of models) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const res = await fetch(baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: llm.temperature,
          max_tokens: maxTokensOverride || llm.maxTokens
        }),
        signal: AbortSignal.timeout(llm.timeoutMs || 120000)
      });
      const text = await res.text();
      if (res.ok) {
        const data = JSON.parse(text);
        const content = data?.choices?.[0]?.message?.content;
        if (content) return content;
        lastError = new Error('Groq returned no content for ' + model);
        continue;
      }
      lastError = new Error('Groq HTTP ' + res.status + ' (' + model + '): ' + text.slice(0, 300));
      lastError.status = res.status;
      // A bad API key will fail the same way on every model.
      if (res.status === 401 || res.status === 403) throw lastError;
      // Free-tier TPM is small: wait for the window instead of burning it.
      if (res.status === 429 && attempt < 3) {
        await sleep(retryAfterSeconds(text));
        continue;
      }
      break;
    }
  }
  throw lastError || new Error('Groq request failed');
}

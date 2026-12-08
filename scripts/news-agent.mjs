#!/usr/bin/env node
/**
 * Vantelyo news agent
 * -------------------
 * Collects items from reliable feeds, scores them, generates ONE original
 * English article per run with Groq, validates it against strict editorial
 * rules, optionally attaches a licensed Wikimedia Commons image, and appends
 * it to _data/blog.json as a DRAFT (never published automatically).
 *
 * Usage:
 *   node scripts/news-agent.mjs               # full run (needs GROQ_API_KEY)
 *   node scripts/news-agent.mjs --dry-run     # collect + score only, no LLM, no writes
 *   node scripts/news-agent.mjs --max=2       # override selection.maxPerRun
 *   node scripts/news-agent.mjs --no-image    # skip the Wikimedia lookup
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOG_PATH = path.join(ROOT, '_data', 'blog.json');
const STATE_PATH = path.join(ROOT, '_data', 'agent-state.json');
const SOURCES_PATH = path.join(ROOT, '_data', 'sources.json');
const RULES_PATH = path.join(ROOT, '_data', 'editorial-rules.json');
const CONTENT_PLAN_PATH = path.join(ROOT, '_data', 'content-plan.json');
const SOCIAL_QUEUE_PATH = path.join(ROOT, '_data', 'social-queue.json');

const USER_AGENT = 'Mozilla/5.0 (compatible; VantelyoBot/1.0; +https://vantelyo.online)';
const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const NO_IMAGE = args.includes('--no-image');
const MAX_OVERRIDE = (() => {
  const a = args.find((x) => x.startsWith('--max='));
  return a ? Number(a.split('=')[1]) : null;
})();

// ---------------------------------------------------------------- utilities
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function log(...parts) {
  console.log('[agent]', ...parts);
}

function warn(...parts) {
  console.warn('[agent]', ...parts);
}

function todayISO() {
  return new Date().toISOString().split('T')[0];
}

function decodeXmlEntities(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function stripHtml(value) {
  return decodeXmlEntities(
    String(value || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function matchTag(block, tag) {
  const m = block.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i'));
  return m ? decodeXmlEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')) : '';
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

function visibleText(html) {
  return stripHtml(String(html || '').replace(/<br\s*\/?>/gi, ' '));
}

function wordCount(html) {
  const text = visibleText(html);
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

function tokenSet(value) {
  return new Set(
    String(value || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
  );
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function ngramSet(text, n) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const set = new Set();
  for (let i = 0; i + n <= words.length; i += 1) set.add(words.slice(i, i + n).join(' '));
  return set;
}

function countCopiedNgrams(articleText, sourceText, n) {
  const article = ngramSet(articleText, n);
  const source = ngramSet(sourceText, n);
  let count = 0;
  for (const g of article) if (source.has(g)) count += 1;
  return count;
}

async function fetchText(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*' },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow'
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return res.text();
}

// ---------------------------------------------------------------- feed parsing
function parseFeed(xml, feed) {
  const blocks = [
    ...[...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]),
    ...[...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0])
  ];
  const items = [];
  for (const block of blocks) {
    const title = stripHtml(matchTag(block, 'title'));
    let link = stripHtml(matchTag(block, 'link'));
    if (!link) {
      const href = block.match(/<link[^>]*href="([^"]+)"/i);
      if (href) link = decodeXmlEntities(href[1]);
    }
    const rawDate = matchTag(block, 'pubDate') || matchTag(block, 'published') || matchTag(block, 'updated') || matchTag(block, 'dc:date');
    const date = rawDate ? new Date(rawDate) : null;
    const description = stripHtml(
      matchTag(block, 'description') || matchTag(block, 'summary') || matchTag(block, 'content:encoded') || matchTag(block, 'content')
    ).slice(0, 1600);
    if (!title || !link) continue;
    items.push({
      title,
      link,
      description,
      date: date && !Number.isNaN(date.getTime()) ? date : null,
      feedName: feed.name,
      category: feed.category,
      weight: feed.weight || 1
    });
  }
  return items;
}

// ---------------------------------------------------------------- scoring
const KEYWORDS = {
  ai: ['ai', 'model', 'llm', 'agent', 'chatgpt', 'claude', 'gemini', 'openai', 'anthropic', 'machine learning', 'neural', 'prompt', 'inference', 'training', 'benchmark', 'hugging face', 'deepmind'],
  robotics: ['robot', 'robotics', 'drone', 'humanoid', 'autonomous', 'sensor', 'lidar', 'actuator', 'manipulation', 'warehouse', 'self-driving'],
  'make-money': ['money', 'monetize', 'monetization', 'revenue', 'income', 'earn', 'business', 'adsense', 'amazon', 'creator', 'creators', 'youtube', 'tiktok', 'instagram', 'affiliate', 'ecommerce', 'saas', 'startup', 'freelance', 'video', 'ai tools', 'passive income', 'content creation'],
  'smart-kitchen': ['food', 'waste', 'kitchen', 'cook', 'recipe', 'storage', 'fridge', 'freeze', 'compost', 'expiry', 'leftover'],
  'privacy-security': ['privacy', 'security', 'password', 'breach', 'malware', 'phishing', 'encryption', 'data', 'hack', 'scam', 'vulnerability'],
  'digital-life': ['app', 'productivity', 'phone', 'android', 'ios', 'software', 'digital', 'workflow', 'tool', 'automation'],
  news: ['launch', 'update', 'technology', 'science', 'company', 'announcement']
};

function freshnessScore(date) {
  if (!date) return 0;
  const days = (Date.now() - date.getTime()) / 86400000;
  if (days < 1) return 30;
  if (days < 2) return 24;
  if (days < 4) return 16;
  if (days < 7) return 8;
  return 0;
}

function keywordScore(item) {
  const words = tokenSet(item.title + ' ' + item.description);
  const keys = KEYWORDS[item.category] || [];
  let hits = 0;
  for (const k of keys) if (words.has(k)) hits += 1;
  return Math.min(hits * 2, 12);
}

function scoreItem(item, rules, planTopics) {
  const sel = rules.selection;
  let score = item.weight * 4 + freshnessScore(item.date) + keywordScore(item);
  const title = item.title.toLowerCase();
  if ((sel.evergreenKeywords || []).some((k) => title.includes(k))) score += sel.evergreenBonus || 0;
  if (item.category === 'news') score -= sel.newsPenalty || 0;
  if ((sel.preferCategories || []).includes(item.category)) score += 2;
  if (planTopics && planTopics.length) {
    const tokens = tokenSet(item.title + ' ' + item.description);
    if (planTopics.some((topic) => jaccard(tokens, topic) > 0.25)) score += sel.planMatchBonus || 0;
  }
  return score;
}

function isTooOld(item, maxAgeDays) {
  if (!item.date) return false;
  return (Date.now() - item.date.getTime()) / 86400000 > maxAgeDays;
}

// ---------------------------------------------------------------- LLM
function retryAfterSeconds(text) {
  const match = String(text || '').match(/try again in\s+([\d.]+)\s*(ms|s|m)/i);
  if (!match) return 20;
  const value = parseFloat(match[1]);
  const seconds = match[2].toLowerCase() === 'ms' ? value / 1000 : match[2].toLowerCase() === 'm' ? value * 60 : value;
  return Math.min(60, Math.max(2, seconds + 2));
}

function sleep(seconds) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

async function callGroq(messages, rules) {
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
          max_tokens: llm.maxTokens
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

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('Model output contains no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

function buildMessages(item, rules, previousErrors, previousDraft) {
  const a = rules.article;
  const e = rules.editorial;
  const system = [
    'You are a senior editor at Vantelyo, a practical technology and smart-living blog.',
    'You write original, accurate, useful articles in English.',
    'You never copy sentences from the source material.',
    'You never invent quotes, numbers, people or events that are not supported by the provided source material.',
    'You output only valid JSON.'
  ].join(' ');
  const user = [
    'SOURCE MATERIAL',
    'Title: ' + item.title,
    'URL: ' + item.link,
    'Feed: ' + item.feedName,
    'Category: ' + item.category,
    'Excerpt: ' + (item.description || '(no excerpt provided)'),
    '',
    'TASK',
    'Write one original article for Vantelyo inspired by this source.',
    '',
    'STRICT RULES',
    '- Audience: ' + e.audience,
    '- Tone: ' + e.tone,
    '- Category: ' + item.category,
    '- Length: ' + a.minWords + ' to ' + a.maxWords + ' words of visible text. Aim for 1500. Each H2 section should hold 2 to 3 paragraphs of 80 to 120 words: this is a long-form article, not a summary.',
    '- Title: ' + a.minTitleChars + ' to ' + a.maxTitleChars + ' characters, informative, sentence case, no clickbait, no exclamation mark, do not reuse the source title.',
    '- Excerpt: ' + a.minExcerptChars + ' to ' + a.maxExcerptChars + ' characters.',
    '- Structure: one intro paragraph, ' + a.minH2 + ' to ' + a.maxH2 + ' H2 sections, at least ' + a.minH3 + ' H3 subsection(s), at least one practical takeaway list (ul or ol), one FAQ section with two questions, one closing paragraph.',
    '- Allowed HTML tags only: ' + a.allowedTags.join(', ') + '.',
    '- Never use: ' + a.forbiddenTags.join(', ') + '.',
    '- Cite the source at least once with: <a href="' + item.link + '">source name</a>.',
    '- Do not copy more than ' + a.copiedNgramSize + ' consecutive words from the source excerpt.',
    '- Add real value: explain context, give concrete steps, compare options when relevant.',
    '- No fabricated quotes. ' + (e.noMedicalAdvice ? 'No medical advice. ' : '') + (e.noPoliticalOpinion ? 'No political opinion. ' : ''),
    '- imageQuery: 2 to 5 English words describing a relevant photo for Wikimedia Commons.',
    '- social: four ready-to-post texts (x, linkedin, redditTitle, redditBody). Do not include URLs, the article link is added separately. No hashtags in redditTitle.',
    '',
    'Return strict JSON with exactly these keys:',
    '{ "title": "...", "excerpt": "...", "content": "<p>...</p>", "imageQuery": "...", "social": { "x": "...", "linkedin": "...", "redditTitle": "...", "redditBody": "..." } }',
    previousErrors && previousErrors.length
      ? '\nYour previous attempt was rejected for these reasons:\n- ' + previousErrors.join('\n- ') + '\nFix every issue.'
      : '',
    previousDraft && previousDraft.content
      ? '\n\nPREVIOUS DRAFT (keep what is good, fix the issues above, and expand it where it is too short):\n' + String(previousDraft.content).slice(0, 6000)
      : ''
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

// ---------------------------------------------------------------- sanitize + validation
function sanitizeHtml(html, rules) {
  let out = String(html || '');
  const forbidden = rules.article.forbiddenTags.join('|');
  out = out.replace(new RegExp('<(?:' + forbidden + ')\\b[^>]*>[\\s\\S]*?<\\/(?:' + forbidden + ')>', 'gi'), '');
  out = out.replace(new RegExp('<(?:' + forbidden + ')\\b[^>]*\\/?>', 'gi'), '');
  out = out.replace(/<\/?h1\b[^>]*>/gi, '');
  out = out.replace(/<([a-z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi, (m, tag, attrs) => {
    const t = tag.toLowerCase();
    if (t === 'a') {
      const href = (attrs.match(/href\s*=\s*"([^"]+)"/i) || attrs.match(/href\s*=\s*'([^']+)'/i) || [])[1];
      return href ? '<a href="' + href + '" rel="noopener">' : '';
    }
    return '<' + t + '>';
  });
  out = out.replace(/<\/?a\b[^>]*>/gi, (m) => (m.startsWith('</') ? '</a>' : (m.includes('href=') ? m : '')));
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function validateArticle(candidate, item, rules) {
  const errors = [];
  const a = rules.article;
  const title = String(candidate.title || '').trim();
  const excerpt = String(candidate.excerpt || '').trim();
  const content = String(candidate.content || '').trim();

  if (title.length < a.minTitleChars || title.length > a.maxTitleChars) {
    errors.push('title length ' + title.length + ' outside ' + a.minTitleChars + '-' + a.maxTitleChars);
  }
  for (const p of a.forbiddenTitlePatterns) {
    try { if (new RegExp(p, 'i').test(title)) errors.push('title matches forbidden pattern: ' + p); } catch (e) { /* ignore bad pattern */ }
  }
  if (title.endsWith('!')) errors.push('title must not end with an exclamation mark');

  if (excerpt.length < a.minExcerptChars || excerpt.length > a.maxExcerptChars) {
    errors.push('excerpt length ' + excerpt.length + ' outside ' + a.minExcerptChars + '-' + a.maxExcerptChars);
  }

  const words = wordCount(content);
  if (words < a.minWords) errors.push('article has ' + words + ' words, minimum is ' + a.minWords);
  if (words > a.maxWords) errors.push('article has ' + words + ' words, maximum is ' + a.maxWords);

  const h2 = (content.match(/<h2\b/gi) || []).length;
  if (h2 < a.minH2) errors.push('article has ' + h2 + ' H2 sections, minimum is ' + a.minH2);
  if (h2 > a.maxH2) errors.push('article has ' + h2 + ' H2 sections, maximum is ' + a.maxH2);

  const h3 = (content.match(/<h3\b/gi) || []).length;
  if (a.minH3 && h3 < a.minH3) errors.push('article has ' + h3 + ' H3 subsections, minimum is ' + a.minH3);

  if (a.requireTakeawayList && !/<(ul|ol)\b/i.test(content)) {
    errors.push('article must include a practical takeaway list (ul or ol)');
  }

  if (rules.social && rules.social.enabled) {
    const s = candidate.social || {};
    for (const key of ['x', 'linkedin', 'redditTitle', 'redditBody']) {
      if (!String(s[key] || '').trim()) errors.push('missing social.' + key);
    }
    if (String(s.x || '').length > rules.social.maxXChars) errors.push('social.x is too long (max ' + rules.social.maxXChars + ')');
    if (String(s.linkedin || '').length > rules.social.maxLinkedinChars) errors.push('social.linkedin is too long (max ' + rules.social.maxLinkedinChars + ')');
    if (String(s.redditTitle || '').length > rules.social.maxRedditTitleChars) errors.push('social.redditTitle is too long');
    if (String(s.redditBody || '').length > rules.social.maxRedditBodyChars) errors.push('social.redditBody is too long');
  }

  const tagMatches = [...content.matchAll(/<\/?([a-z0-9]+)\b/gi)].map((m) => m[1].toLowerCase());
  for (const t of tagMatches) {
    if (!a.allowedTags.includes(t)) errors.push('disallowed tag: ' + t);
  }

  if (a.requireSourceLink && !content.includes(item.link)) {
    errors.push('article must link to the source URL: ' + item.link);
  }

  const copied = countCopiedNgrams(visibleText(content), item.description || '', a.copiedNgramSize);
  if (copied > a.maxCopiedNgrams) {
    errors.push('too many copied ' + a.copiedNgramSize + '-word sequences from the source: ' + copied);
  }

  const lower = visibleText(content).toLowerCase();
  for (const p of a.forbiddenContentPatterns) {
    try { if (new RegExp(p, 'i').test(lower)) errors.push('content matches forbidden pattern: ' + p); } catch (e) { /* ignore */ }
  }

  return { errors, words, h2, h3 };
}

// ---------------------------------------------------------------- Wikimedia image
function licenseAllowed(license, allowed) {
  const clean = String(license || '').trim();
  if (!clean) return false;
  return allowed.some((l) => clean.toLowerCase().startsWith(l.toLowerCase()) || clean.toLowerCase().includes(l.toLowerCase()));
}

function cleanImageUrl(value) {
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('utm_')) url.searchParams.delete(key);
    }
    return url.toString();
  } catch (e) {
    return value;
  }
}

async function findWikimediaImage(query, rules) {
  if (!query) return null;
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: query + ' filetype:bitmap',
    gsrnamespace: '6',
    gsrlimit: '10',
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiurlwidth: '1200',
    format: 'json',
    origin: '*'
  });
  const res = await fetch('https://commons.wikimedia.org/w/api.php?' + params.toString(), {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  for (const page of pages) {
    const info = page.imageinfo && page.imageinfo[0];
    if (!info) continue;
    if ((info.width || 0) < rules.image.minWidth) continue;
    const meta = info.extmetadata || {};
    const license = meta.LicenseShortName?.value || '';
    if (!licenseAllowed(license, rules.image.allowedLicenses)) continue;
    return {
      url: cleanImageUrl(info.thumburl || info.url),
      credit: stripHtml(meta.Artist?.value || meta.Credit?.value || 'Wikimedia Commons'),
      license,
      source: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.title || '')
    };
  }
  return null;
}

// ---------------------------------------------------------------- main
async function collectCandidates(sources, blog, state, rules, planTopics) {
  const all = [];
  for (const feed of sources.feeds.filter((f) => f.enabled !== false)) {
    try {
      const xml = await fetchText(feed.url);
      const items = parseFeed(xml, feed);
      all.push(...items);
      log('feed', feed.name + ':', items.length, 'items');
    } catch (e) {
      warn('feed failed', feed.name + ':', e.message);
    }
  }

  const seen = new Map((state.seen || []).map((s) => [s.url, s]));
  const blogTitles = blog.posts.map((p) => tokenSet(p.title));
  const blogSlugs = new Set(blog.posts.map((p) => p.slug));
  const candidates = [];

  for (const item of all) {
    if (!item.link || !item.title) continue;
    if (isTooOld(item, rules.selection.maxAgeDays)) continue;
    const prev = seen.get(item.link);
    if (prev && (prev.status === 'draft' || (prev.attempts || 0) >= 3)) continue;
    if (blogSlugs.has(slugify(item.title))) continue;
    const t = tokenSet(item.title);
    if (blogTitles.some((bt) => jaccard(t, bt) > 0.6)) continue;
    candidates.push(Object.assign({}, item, { score: scoreItem(item, rules, planTopics) }));
  }

  candidates.sort((x, y) => y.score - x.score);
  return candidates;
}

// Social copy is a nice-to-have: fill gaps with simple templates so a good
// article is never rejected just because the model forgot a social field.
function fillMissingSocial(candidate) {
  const social = candidate.social && typeof candidate.social === 'object' ? candidate.social : {};
  const title = String(candidate.title || '').trim();
  const excerpt = String(candidate.excerpt || '').trim();
  if (!social.x) social.x = (title + (excerpt ? ' -- ' + excerpt : '')).slice(0, 270);
  if (!social.linkedin) social.linkedin = (excerpt || title + '.') + '\n\nFull guide on the blog.';
  if (!social.redditTitle) social.redditTitle = title;
  if (!social.redditBody) social.redditBody = excerpt || 'A short summary of the guide.';
  candidate.social = social;
  return candidate;
}

async function generateValidatedArticle(item, rules) {
  let previousErrors = null;
  let previousDraft = null;
  let lastErrors = [];
  for (let attempt = 0; attempt <= rules.article.maxRegenerations; attempt += 1) {
    log('generating (attempt ' + (attempt + 1) + ') for:', item.title.slice(0, 90));
    const raw = await callGroq(buildMessages(item, rules, previousErrors, previousDraft), rules);
    const parsed = extractJson(raw);
    parsed.content = sanitizeHtml(parsed.content, rules);
    fillMissingSocial(parsed);
    const check = validateArticle(parsed, item, rules);
    if (!check.errors.length) {
      log('article valid:', check.words, 'words,', check.h2, 'H2');
      return { article: parsed, errors: [] };
    }
    lastErrors = check.errors;
    const onlyLength = check.errors.length > 0 && check.errors.every((msg) => /words/.test(msg));
    previousErrors = onlyLength
      ? check.errors.concat([
          'The draft is too short. Develop every section with concrete detail, examples, numbers, steps and a comparison instead of adding filler. Keep the same title and structure.'
        ])
      : check.errors;
    previousDraft = parsed;
    warn('attempt rejected:', check.errors.join(' | '));
  }
  return { article: null, errors: lastErrors };
}

async function main() {
  const sources = readJson(SOURCES_PATH);
  const rules = readJson(RULES_PATH);
  const blog = readJson(BLOG_PATH);
  const contentPlan = fs.existsSync(CONTENT_PLAN_PATH) ? readJson(CONTENT_PLAN_PATH) : { topics: [] };
  const planTopics = (contentPlan.topics || [])
    .filter((t) => t.status !== 'done')
    .map((t) => tokenSet(t.title + ' ' + (t.keywords || []).join(' ')));
  const socialQueue = fs.existsSync(SOCIAL_QUEUE_PATH) ? readJson(SOCIAL_QUEUE_PATH) : { items: [] };
  const state = fs.existsSync(STATE_PATH)
    ? readJson(STATE_PATH)
    : { seen: [], lastRun: null };

  const maxPerRun = MAX_OVERRIDE || rules.selection.maxPerRun;
  const candidates = await collectCandidates(sources, blog, state, rules, planTopics);

  log(candidates.length, 'candidate(s) after dedupe');
  for (const c of candidates.slice(0, 10)) {
    log('  ' + c.score + '  [' + c.category + ']  ' + c.title.slice(0, 100));
  }

  if (DRY_RUN) {
    log('dry run: stopping before generation and writes');
    return;
  }

  const pool = candidates
    .filter((c) => c.score >= rules.selection.minScore)
    .slice(0, Math.max(maxPerRun * 2, 2));
  if (!pool.length) {
    log('nothing relevant enough today, no draft created');
    state.lastRun = new Date().toISOString();
    writeJson(STATE_PATH, state);
    return;
  }

  let created = 0;
  for (const item of pool) {
    if (created >= maxPerRun) break;
    const prev = (state.seen || []).find((s) => s.url === item.link);
    try {
      const result = await generateValidatedArticle(item, rules);
      if (!result.article) {
        const reason = result.errors.join(' | ').slice(0, 300);
        if (prev) {
          prev.attempts = (prev.attempts || 0) + 1;
          prev.error = reason;
        } else {
          state.seen.push({ url: item.link, title: item.title, at: todayISO(), status: 'failed', attempts: 1, error: reason });
        }
        continue;
      }
      const article = result.article;

      let image = null;
      if (!NO_IMAGE) {
        try {
          image = await findWikimediaImage(article.imageQuery || item.title, rules);
          log(image ? 'image: ' + image.license + ' ' + image.url : 'no licensed Wikimedia image found, leaving it empty');
        } catch (e) {
          warn('image lookup failed:', e.message);
        }
      }

      const baseSlug = slugify(article.title);
      let slug = baseSlug;
      let n = 2;
      while (blog.posts.some((p) => p.slug === slug)) {
        slug = baseSlug + '-' + n;
        n += 1;
      }

      const words = wordCount(article.content);
      const post = {
        id: String(Date.now()),
        title: article.title.trim(),
        slug,
        lang: 'en',
        category: item.category,
        categoryLabel: ({ ai: 'AI', robotics: 'Robotics', 'make-money': 'Make Money', 'smart-kitchen': 'Smart Kitchen', 'privacy-security': 'Privacy & Security', 'digital-life': 'Digital Life', news: 'News' })[item.category] || item.category,
        excerpt: article.excerpt.trim(),
        content: article.content,
        image: image ? image.url : '',
        readTime: Math.max(rules.article.minReadTimeMinutes, Math.round(words / 200)) + ' min',
        date: todayISO(),
        updated: todayISO(),
        status: 'draft',
        static: false,
        alternates: [],
        author: 'Vantelyo',
        publisher: 'Vantelyo',
        sources: [item.link],
        sourceTitle: item.title,
        generatedBy: 'news-agent'
      };
      if (image) {
        post.imageCredit = image.credit;
        post.imageLicense = image.license;
        post.imageSource = image.source;
      }

      blog.posts.unshift(post);
      created += 1;
      if (article.social && rules.social && rules.social.enabled) {
        socialQueue.items.unshift({
          slug,
          title: post.title,
          url: 'https://vantelyo.online/blog/post.html?slug=' + encodeURIComponent(slug),
          at: todayISO(),
          x: article.social.x,
          linkedin: article.social.linkedin,
          redditTitle: article.social.redditTitle,
          redditBody: article.social.redditBody
        });
        socialQueue.items = socialQueue.items.slice(0, 200);
      }
      state.seen.push({ url: item.link, title: item.title, at: todayISO(), status: 'draft', attempts: 1 });
      log('draft created:', slug);
    } catch (e) {
      warn('generation failed for', item.title.slice(0, 80) + ':', e.message);
      const reason = String(e.message || e).slice(0, 300);
      if (prev) {
        prev.attempts = (prev.attempts || 0) + 1;
        prev.error = reason;
      } else {
        state.seen.push({ url: item.link, title: item.title, at: todayISO(), status: 'failed', attempts: 1, error: reason });
      }
    }
  }

  state.seen = (state.seen || []).slice(-rules.selection.maxSeenEntries);
  state.lastRun = new Date().toISOString();

  if (created > 0) {
    writeJson(BLOG_PATH, blog);
    log(created, 'draft(s) added to blog.json');
    if (rules.social && rules.social.enabled) {
      socialQueue.updatedAt = new Date().toISOString();
      writeJson(SOCIAL_QUEUE_PATH, socialQueue);
      log('social queue updated');
    }
  } else {
    log('no draft created this run');
  }
  writeJson(STATE_PATH, state);
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_MAIN) {
  main().catch((e) => {
    console.error('[agent] fatal:', e);
    process.exit(1);
  });
}

export { sanitizeHtml, validateArticle, countCopiedNgrams, wordCount, slugify, parseFeed, generateValidatedArticle };
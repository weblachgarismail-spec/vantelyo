#!/usr/bin/env node
/**
 * Vantelyo translation agent
 * --------------------------
 * Translates published articles into other languages of the site.
 *
 *  - Arabic (ar): automatic for every published article without an Arabic
 *    version, and manual on demand. The Arabic version gets a MSA summary and
 *    a Moroccan Darija explanation, and is created as a DRAFT for review.
 *  - French (fr): manual only. The admin requests it when a topic deserves
 *    French readers; nothing is translated into French automatically.
 *
 * Requests are stored on a post as `translationRequests: ["ar", "fr"]`
 * (the legacy `translateRequested` flag still means Arabic).
 *
 * Usage:
 *   node scripts/translate-agent.mjs            # auto AR + requested AR/FR
 *   node scripts/translate-agent.mjs --dry-run  # list targets only
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callGroq } from './lib/groq.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOG_PATH = path.join(ROOT, '_data', 'blog.json');
const RULES_PATH = path.join(ROOT, '_data', 'editorial-rules.json');
const STATE_PATH = path.join(ROOT, '_data', 'translation-state.json');

const DRY_RUN = process.argv.includes('--dry-run');
const MAX_OVERRIDE = (() => {
  const arg = process.argv.find((x) => x.startsWith('--max='));
  return arg ? Number(arg.split('=')[1]) : null;
})();

const LANG_NAMES = { ar: 'Modern Standard Arabic (فصحى)', fr: 'French' };
const AUTO_LANGS = new Set(['ar']);
const CATEGORY_LABELS = {
  ar: {
    ai: 'الذكاء الاصطناعي',
    robotics: 'الروبوتات',
    'make-money': 'كسب المال',
    'smart-kitchen': 'مطبخ ذكي',
    'privacy-security': 'الخصوصية والأمان',
    'digital-life': 'الحياة الرقمية',
    news: 'أخبار'
  },
  fr: {
    ai: 'Intelligence artificielle',
    robotics: 'Robotique',
    'make-money': "Gagner de l'argent",
    'smart-kitchen': 'Cuisine intelligente',
    'privacy-security': 'Confidentialité et sécurité',
    'digital-life': 'Vie numérique',
    news: 'Actualités'
  }
};

// ---------------------------------------------------------------- utilities
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function log(...parts) {
  console.log('[translate]', ...parts);
}

function warn(...parts) {
  console.warn('[translate]', ...parts);
}

function todayISO() {
  return new Date().toISOString().split('T')[0];
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordCount(html) {
  const text = stripHtml(html);
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

function scriptRatio(text, lang) {
  const letters = String(text || '').match(/\p{L}/gu) || [];
  if (!letters.length) return 0;
  const matching = letters.filter((ch) =>
    lang === 'ar' ? /[\u0600-\u06FF]/.test(ch) : /[A-Za-zÀ-ÿ]/.test(ch)
  ).length;
  return matching / letters.length;
}

function arabicRatio(text) {
  return scriptRatio(text, 'ar');
}

function arabicSlug(title) {
  return String(title || '')
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 70)
    .replace(/-+$/g, '');
}

function latinSlug(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80);
}

function slugFor(lang, title) {
  return lang === 'ar' ? arabicSlug(title) : latinSlug(title);
}

function uniqueSlug(blog, base, fallback) {
  let slug = base || fallback;
  let n = 2;
  while (blog.posts.some((p) => p.slug === slug)) {
    slug = (base || fallback) + '-' + n;
    n += 1;
  }
  return slug;
}

function requestedLangs(group) {
  const langs = new Set();
  for (const post of group) {
    for (const lang of post.translationRequests || []) langs.add(lang);
    if (post.translateRequested === true) langs.add('ar');
  }
  return langs;
}

// ---------------------------------------------------------------- grouping
function groupOf(blog, post) {
  const bySlug = new Map(blog.posts.map((p) => [p.slug, p]));
  const group = new Map([[post.slug, post]]);
  const queue = [post];
  while (queue.length) {
    const current = queue.pop();
    for (const alt of current.alternates || []) {
      const sibling = bySlug.get(alt.slug);
      if (sibling && !group.has(sibling.slug)) {
        group.set(sibling.slug, sibling);
        queue.push(sibling);
      }
    }
    for (const other of blog.posts) {
      if (group.has(other.slug)) continue;
      if ((other.alternates || []).some((a) => a.slug === current.slug)) {
        group.set(other.slug, other);
        queue.push(other);
      }
    }
  }
  return [...group.values()];
}

function buildGroups(blog) {
  const used = new Set();
  const groups = [];
  for (const post of blog.posts) {
    if (used.has(post.slug)) continue;
    const group = groupOf(blog, post);
    group.forEach((p) => used.add(p.slug));
    groups.push(group);
  }
  return groups;
}

// ---------------------------------------------------------------- HTML split
const SPLIT_RE = /(?<=<\/(?:p|h2|h3|ul|ol|blockquote)>)\s*/;

function splitHtml(html, maxChars) {
  const pieces = String(html || '').split(SPLIT_RE).filter((p) => p.trim());
  const chunks = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length > maxChars) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? current + '\n' + piece : piece;
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.length ? chunks : [String(html || '')];
}

// ---------------------------------------------------------------- prompts
function contentMessages(chunk, lang, prevSource, prevTranslation, feedback) {
  const context = [];
  if (prevSource) context.push('Previous source excerpt:\n' + prevSource.slice(-400));
  if (prevTranslation) context.push('Previous translation (for continuity):\n' + prevTranslation.slice(-400));
  if (feedback && feedback.length) {
    context.push('Your previous translation of this segment was rejected for:\n- ' + feedback.join('\n- ') + '\nFix every issue. Keep EVERY heading, list and link exactly as in the source.');
  }
  return [
    {
      role: 'system',
      content:
        `You are a professional translator and editor. Translate into ${LANG_NAMES[lang]}. ` +
        'Preserve the HTML structure exactly: same tags, same nesting, same attributes, same number of headings. Never translate URLs, code, product names or model IDs. ' +
        'Do not add or remove sections, do not summarize, do not explain. Output only the translated HTML, with no commentary or markdown fences.'
    },
    {
      role: 'user',
      content: (context.length ? context.join('\n\n') + '\n\n' : '') + `Translate this segment into ${LANG_NAMES[lang]}:\n\n` + chunk
    }
  ];
}

function titleMessages(title, excerpt, lang) {
  return [
    {
      role: 'system',
      content:
        `You translate editorial fields into ${LANG_NAMES[lang]}. Keep the meaning and the tone: no clickbait, no added words. ` +
        'Return strict JSON with exactly two keys: {"title": "...", "excerpt": "..."}'
    },
    {
      role: 'user',
      content: JSON.stringify({ title, excerpt })
    }
  ];
}

function noteMessages(title, text) {
  return [
    {
      role: 'system',
      content:
        'You write for a Moroccan audience. Return strict JSON with exactly two keys: ' +
        '{"summary": "two sentences in Modern Standard Arabic", "darija": "three sentences in Moroccan Darija (Arabic script), explaining the article simply to a Moroccan reader"}. ' +
        'The summary must state what the article covers. The Darija note must explain it in everyday words, not translate word for word.'
    },
    {
      role: 'user',
      content: 'Article title: ' + title + '\n\nArticle:\n\n' + text.slice(0, 5000)
    }
  ];
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('Model output contains no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

// ---------------------------------------------------------------- translation
async function translateFields(source, rules, lang) {
  const raw = await callGroq(titleMessages(source.title, source.excerpt || '', lang), rules, rules.translation.titleMaxTokens);
  const parsed = extractJson(raw);
  const title = String(parsed.title || '').trim();
  const excerpt = String(parsed.excerpt || '').trim();
  if (!title || scriptRatio(title, lang) < 0.5) throw new Error(`translated title is missing or not in ${lang}`);
  if (!excerpt || scriptRatio(excerpt, lang) < 0.5) throw new Error(`translated excerpt is missing or not in ${lang}`);
  return { title, excerpt };
}

function tagStats(html) {
  const stats = {};
  for (const match of String(html).matchAll(/<([a-z0-9]+)\b[^>]*>/gi)) {
    const tag = match[1].toLowerCase();
    stats[tag] = (stats[tag] || 0) + 1;
  }
  return stats;
}

function chunkErrors(source, translated) {
  const errors = [];
  const expected = tagStats(source);
  const got = tagStats(translated);
  for (const tag of ['h2', 'h3', 'p', 'ul', 'ol', 'li', 'blockquote', 'a', 'strong', 'em']) {
    if ((expected[tag] || 0) !== (got[tag] || 0)) {
      errors.push(`<${tag}>: expected ${expected[tag] || 0}, got ${got[tag] || 0}`);
    }
  }
  for (const match of String(source).matchAll(/href="([^"]+)"/g)) {
    if (!translated.includes(match[1])) errors.push('missing link ' + match[1]);
  }
  return errors;
}

async function translateContent(sourceContent, rules, lang) {
  const chunks = splitHtml(sourceContent, rules.translation.chunkChars);
  const outputs = [];
  let prevSource = '';
  let prevTranslation = '';
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    log(`  translating segment ${i + 1}/${chunks.length} to ${lang} (${chunk.length} chars)`);
    let translated = '';
    let feedback = null;
    let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const raw = await callGroq(contentMessages(chunk, lang, prevSource, prevTranslation, feedback), rules, rules.translation.chunkMaxTokens);
        const clean = raw.trim().replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/, '');
        if (!clean) throw new Error('empty translation');
        if (scriptRatio(stripHtml(clean), lang) < 0.4) throw new Error('output is not mostly ' + lang);
        const errors = chunkErrors(chunk, clean);
        if (errors.length) {
          feedback = errors;
          throw new Error('structure changed: ' + errors.join(' | '));
        }
        translated = clean;
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
        warn('  segment failed (attempt ' + attempt + '):', e.message);
      }
    }
    if (lastError) throw lastError;
    outputs.push(translated);
    prevSource = chunk;
    prevTranslation = translated;
  }
  return outputs.join('\n\n');
}

async function writeNote(arTitle, arContent, rules) {
  try {
    const raw = await callGroq(noteMessages(arTitle, stripHtml(arContent)), rules, rules.translation.noteMaxTokens);
    const parsed = extractJson(raw);
    return {
      summary: String(parsed.summary || '').trim(),
      darija: String(parsed.darija || '').trim()
    };
  } catch (e) {
    warn('note generation failed:', e.message);
    return { summary: '', darija: '' };
  }
}

function validateTranslation(translated, source, rules, lang) {
  const errors = [];
  const sourceWords = wordCount(source.content);
  const targetWords = wordCount(translated.content);
  const minWords = Math.floor(sourceWords * rules.translation.minWordsRatio);
  if (targetWords < minWords) errors.push(`translation has ${targetWords} words, expected at least ${minWords}`);
  const srcH2 = (source.content.match(/<h2\b/gi) || []).length;
  const trH2 = (translated.content.match(/<h2\b/gi) || []).length;
  if (Math.abs(srcH2 - trH2) > 1) errors.push(`H2 count differs (source ${srcH2}, translation ${trH2})`);
  if (scriptRatio(stripHtml(translated.content), lang) < 0.5) errors.push('content is not mostly in ' + lang);
  for (const match of String(source.content).matchAll(/href="(https?:\/\/[^"]+)"/g)) {
    if (!translated.content.includes(match[1])) errors.push('missing source link ' + match[1]);
  }
  const tags = [...translated.content.matchAll(/<\/?([a-z0-9]+)\b/gi)].map((m) => m[1].toLowerCase());
  for (const tag of tags) {
    if (!rules.article.allowedTags.includes(tag)) errors.push('disallowed tag: ' + tag);
  }
  return errors;
}

// ---------------------------------------------------------------- main
function isPublished(post) {
  return post && post.status !== 'draft' && post.content;
}

function translationTargets(blog, state) {
  const groups = buildGroups(blog);
  const failures = (state.entries || []).filter((e) => e.status === 'failed');
  const targets = [];
  for (const group of groups) {
    const published = group.filter(isPublished);
    if (!published.length) continue;
    const requested = requestedLangs(group);
    for (const lang of ['ar', 'fr']) {
      const existing = group.find((p) => p.lang === lang);
      const wants = requested.has(lang);
      if (existing && !wants) continue;
      if (!existing && !wants && !AUTO_LANGS.has(lang)) continue;
      // Do not loop forever on a translation that keeps failing.
      const failCount = failures.filter(
        (f) => f.target === lang && (f.group || []).some((slug) => group.some((g) => g.slug === slug))
      ).length;
      if (!wants && failCount >= 2) continue;
      const preferred = lang === 'ar' ? ['en', 'fr'] : ['en', 'ar'];
      const source = preferred.map((l) => published.find((p) => p.lang === l)).find(Boolean);
      if (!source) continue;
      targets.push({ group, source, existing, lang, mode: existing ? 'manual' : wants ? 'requested' : 'auto' });
    }
  }
  // Manual requests first, then automatic work.
  const rank = (t) => (t.mode === 'auto' ? 1 : 0);
  targets.sort((a, b) => rank(a) - rank(b));
  return targets;
}

async function main() {
  const blog = readJson(BLOG_PATH);
  const rules = readJson(RULES_PATH);
  const state = fs.existsSync(STATE_PATH) ? readJson(STATE_PATH) : { entries: [], lastRun: null };
  const maxPerRun = MAX_OVERRIDE || rules.translation.maxPerRun;

  const targets = translationTargets(blog, state);
  log(targets.length, 'translation target(s)');
  for (const t of targets.slice(0, 10)) {
    log('  [' + t.mode + '] ' + t.lang + ' <- ' + t.source.lang + ': ' + t.source.title.slice(0, 80) + (t.existing ? ' (replacing ' + t.existing.slug + ')' : ''));
  }
  if (DRY_RUN) {
    log('dry run: stopping before translation');
    return;
  }

  let done = 0;
  for (const target of targets) {
    if (done >= maxPerRun) break;
    const { group, source, existing, lang, mode } = target;
    log('translating to ' + lang + ':', source.title.slice(0, 80));
    try {
      const fields = await translateFields(source, rules, lang);
      const content = await translateContent(source.content, rules, lang);

      // Validate the strict translation first; the MSA summary and Darija
      // note are editorial extras added afterwards.
      const errors = validateTranslation({ title: fields.title, excerpt: fields.excerpt, content }, source, rules, lang);
      if (errors.length) throw new Error('validation failed: ' + errors.join(' | '));

      let finalContent = content;
      if (lang === 'ar') {
        const note = await writeNote(fields.title, content, rules);
        const summaryHtml = note.summary ? `<p><strong>ملخص:</strong> ${note.summary}</p>\n` : '';
        const darijaHtml = note.darija ? `\n<h2>شرح بالدارجة المغربية</h2>\n<p>${note.darija}</p>` : '';
        finalContent = summaryHtml + content + darijaHtml;
      }

      const candidate = { title: fields.title, excerpt: fields.excerpt, content: finalContent };

      if (existing) {
        Object.assign(existing, {
          title: candidate.title,
          excerpt: candidate.excerpt,
          content: candidate.content,
          updated: todayISO(),
          status: 'draft'
        });
        log('  updated existing ' + lang + ' draft:', existing.slug);
      } else {
        const template = blog.posts.find((p) => p.lang === lang && p.static === true);
        const slug = uniqueSlug(blog, slugFor(lang, candidate.title), source.slug + '-' + lang);
        const targetWords = wordCount(candidate.content);
        const newPost = {
          id: String(Date.now() + blog.posts.length),
          title: candidate.title,
          slug,
          lang,
          category: source.category,
          categoryLabel: (CATEGORY_LABELS[lang] || {})[source.category] || source.category,
          excerpt: candidate.excerpt,
          content: candidate.content,
          image: source.image || '',
          readTime: Math.max(4, Math.round(targetWords / (lang === 'ar' ? 180 : 200))) + ' min',
          date: todayISO(),
          updated: todayISO(),
          status: 'draft',
          static: Boolean(template),
          alternates: group.filter((p) => p.lang !== lang).map((p) => ({ lang: p.lang, slug: p.slug })),
          author: 'Vantelyo',
          publisher: 'Vantelyo',
          translatedFrom: source.slug,
          sources: source.sources || []
        };
        blog.posts.push(newPost);
        if (template) {
          fs.copyFileSync(
            path.join(ROOT, 'blog', `${template.slug}.html`),
            path.join(ROOT, 'blog', `${slug}.html`)
          );
        }
        log('  created ' + lang + ' draft:', slug, template ? '(static)' : '(dynamic)');
      }

      const targetPost = existing || blog.posts[blog.posts.length - 1];
      for (const sibling of group) {
        if (sibling.slug === targetPost.slug) continue;
        sibling.alternates = (sibling.alternates || []).filter((a) => a.lang !== lang);
        sibling.alternates.push({ lang, slug: targetPost.slug });
      }
      for (const member of group) {
        member.translationRequests = (member.translationRequests || []).filter((l) => l !== lang);
        if (lang === 'ar') delete member.translateRequested;
        if (lang === 'ar') delete member.translateRequestedAt;
      }

      state.entries.push({
        group: group.map((p) => p.slug),
        target: lang,
        targetSlug: targetPost.slug,
        mode,
        at: todayISO(),
        status: 'draft'
      });
      done += 1;
    } catch (e) {
      warn('translation failed for', source.slug + ' -> ' + lang + ':', e.message);
      state.entries.push({
        group: group.map((p) => p.slug),
        target: lang,
        targetSlug: existing ? existing.slug : null,
        mode,
        at: todayISO(),
        status: 'failed',
        error: String(e.message || e).slice(0, 300)
      });
    }
  }

  state.entries = state.entries.slice(-500);
  state.lastRun = new Date().toISOString();
  writeJson(BLOG_PATH, blog);
  writeJson(STATE_PATH, state);
  log(done, 'translation(s) written');
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_MAIN) {
  main().catch((e) => {
    console.error('[translate] fatal:', e);
    process.exit(1);
  });
}

export { splitHtml, arabicSlug, latinSlug, groupOf, validateTranslation, scriptRatio, arabicRatio, translateContent, translateFields, translationTargets, chunkErrors };

#!/usr/bin/env node
/**
 * Builds feed.xml (RSS 2.0) from _data/blog.json.
 * Drafts are excluded. Static posts link to their .html page, dynamic ones
 * to post.html?slug=... The file is rebuilt automatically by the
 * build-feed GitHub workflow whenever _data/blog.json changes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://vantelyo.online';
const MAX_ITEMS = 30;

const blog = JSON.parse(fs.readFileSync(path.join(ROOT, '_data', 'blog.json'), 'utf8'));
const posts = (Array.isArray(blog.posts) ? blog.posts : [])
  .filter((p) => p && p.status !== 'draft')
  .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  .slice(0, MAX_ITEMS);

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function urlFor(post) {
  const slug = encodeURIComponent(post.slug);
  return post.static ? `${SITE}/blog/${slug}.html` : `${SITE}/blog/post.html?slug=${slug}`;
}

function pubDate(value) {
  const d = new Date(String(value || '') + 'T08:00:00Z');
  return Number.isNaN(d.getTime()) ? new Date().toUTCString() : d.toUTCString();
}

const items = posts.map((post) => [
  '    <item>',
  '      <title>' + esc(post.title) + '</title>',
  '      <link>' + esc(urlFor(post)) + '</link>',
  '      <guid isPermaLink="true">' + esc(urlFor(post)) + '</guid>',
  '      <pubDate>' + pubDate(post.date) + '</pubDate>',
  '      <description>' + esc(post.excerpt || '') + '</description>',
  '      <category>' + esc(post.categoryLabel || post.category || '') + '</category>',
  '    </item>'
].join('\n')).join('\n');

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Vantelyo</title>
    <link>${SITE}/blog/</link>
    <description>Technology, apps and smarter living.</description>
    <language>en</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;

fs.writeFileSync(path.join(ROOT, 'feed.xml'), xml, 'utf8');
console.log('feed.xml written with', posts.length, 'published items');

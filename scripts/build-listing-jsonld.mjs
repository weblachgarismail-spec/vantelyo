#!/usr/bin/env node
/**
 * Regenerates the ItemList JSON-LD in blog/index.html from _data/blog.json.
 * Drafts are excluded. Run after blog.json changes (the build-feed
 * workflow can call both scripts).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://vantelyo.online';
const INDEX = path.join(ROOT, 'blog', 'index.html');
const MAX = 30;

const blog = JSON.parse(fs.readFileSync(path.join(ROOT, '_data', 'blog.json'), 'utf8'));
const posts = (Array.isArray(blog.posts) ? blog.posts : [])
  .filter((p) => p && p.status !== 'draft')
  .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  .slice(0, MAX);

const itemList = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  '@id': SITE + '/blog/#postlist',
  itemListElement: posts.map((post, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: post.title,
    url: post.static
      ? `${SITE}/blog/${encodeURIComponent(post.slug)}.html`
      : `${SITE}/blog/post.html?slug=${encodeURIComponent(post.slug)}`
  }))
};

let html = fs.readFileSync(INDEX, 'utf8');
const block = `<script type="application/ld+json">${JSON.stringify(itemList)}</script>`;
const re = /<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@type":"ItemList"[\s\S]*?<\/script>/;
if (!re.test(html)) throw new Error('ItemList JSON-LD block not found in blog/index.html');
html = html.replace(re, block);
fs.writeFileSync(INDEX, html, 'utf8');
console.log('listing JSON-LD regenerated with', posts.length, 'items');

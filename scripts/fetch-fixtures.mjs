#!/usr/bin/env node
/**
 * Fetches today's football fixtures from API-Football into _data/fixtures.json.
 * The API key is read from API_FOOTBALL_KEY and must never be committed.
 * Run by the fixtures GitHub workflow; the static site reads the JSON.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_data', 'fixtures.json');
const BASE = 'https://v3.football.api-sports.io';
const TZ = 'Africa/Casablanca';
const MAX_MATCHES = 90;

const key = (process.env.API_FOOTBALL_KEY || '').trim();
if (!key) {
  console.log('[fixtures] API_FOOTBALL_KEY is not set, keeping the current file');
  process.exit(0);
}

function today() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function api(pathname) {
  const res = await fetch(BASE + pathname, {
    headers: { 'x-apisports-key': key },
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + pathname);
  const data = await res.json();
  if (data.errors && Object.keys(data.errors).length) {
    throw new Error('API error: ' + JSON.stringify(data.errors).slice(0, 300));
  }
  return data.response || [];
}

async function main() {
  const date = today();
  const fixtures = await api(`/fixtures?date=${date}&timezone=${encodeURIComponent(TZ)}`);

  const matches = fixtures
    .sort((a, b) => String(b.fixture.status.short).localeCompare(String(a.fixture.status.short)) || String(a.fixture.date).localeCompare(String(b.fixture.date)))
    .slice(0, MAX_MATCHES)
    .map((f) => ({
      league: f.league?.name || '',
      country: f.league?.country || '',
      logo: f.league?.logo || '',
      home: f.teams?.home?.name || '',
      away: f.teams?.away?.name || '',
      homeLogo: f.teams?.home?.logo || '',
      awayLogo: f.teams?.away?.logo || '',
      goalsHome: f.goals?.home,
      goalsAway: f.goals?.away,
      status: f.fixture?.status?.short || '',
      statusLong: f.fixture?.status?.long || '',
      elapsed: f.fixture?.status?.elapsed,
      date: f.fixture?.date || ''
    }));

  const payload = {
    updatedAt: new Date().toISOString(),
    date,
    source: 'API-Football',
    count: matches.length,
    matches
  };
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`[fixtures] ${matches.length} matches written for ${date}`);
}

main().catch((e) => {
  console.error('[fixtures] fatal:', e.message);
  process.exit(1);
});

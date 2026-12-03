// n8n Code node: "Parse, clean & dedupe news" (copied from the workflow export by sync_from_workflow.py)
// Parse the RSS XML, clean it, and remove anything we should not post about.
// Everything here is deterministic code: no AI tokens are spent on junk or duplicates.
const c = $('Config').first().json;
const feeds = $('Build feed list').all().map(i => i.json);
const responses = $input.all();

// ---------- small text utilities ----------
function decodeEntities(s) {
  if (!s) return '';
  let out = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  for (let k = 0; k < 2; k++) { // Google News double-encodes the description
    out = out.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  }
  return out;
}
const stripTags = s => (s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (block, name) => {
  const m = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'));
  return m ? m[1] : '';
};
const norm = s => (s || '').toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = s => new Set(norm(s).split(' ').filter(w => w.length > 2));
function similarity(a, b) { // Jaccard similarity of word sets
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
const findKeyword = (text, list) => {
  const t = ' ' + norm(text) + ' ';
  return (list || []).find(k => t.includes(' ' + norm(k) + ' ')) || null;
};

// ---------- memory: what we already posted (from the content calendar sheet) ----------
let past = [];
try {
  past = $('Read past posts').all().map(i => i.json).filter(r => r && (r.source_url || r.source_title));
} catch (e) { past = []; }
const usedUrls = new Set(past.map(r => r.source_url).filter(Boolean));
const pastTitles = past.map(r => r.source_title).filter(Boolean);

// ---------- parse every feed ----------
const stats = { fetched: 0, too_old: 0, blocked_topic: 0, competitor: 0, already_posted: 0, duplicate: 0, kept: 0 };
const feedErrors = [];
const all = [];

responses.forEach((r, idx) => {
  const feed = feeds[idx] || {};
  const xml = typeof r.json.data === 'string' ? r.json.data : '';
  if (!xml) {
    const err = r.json.error ? (r.json.error.message || JSON.stringify(r.json.error)) : 'empty response';
    feedErrors.push({ query: feed.query, error: String(err).slice(0, 200) });
    return;
  }
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const b of blocks) {
    stats.fetched++;
    const publisher = stripTags(decodeEntities(tag(b, 'source')));
    let title = stripTags(decodeEntities(tag(b, 'title')));
    if (publisher && title.endsWith(' - ' + publisher)) title = title.slice(0, -(publisher.length + 3)).trim();
    const link = stripTags(decodeEntities(tag(b, 'link')));
    const pub = new Date(stripTags(tag(b, 'pubDate')));
    let snippet = stripTags(decodeEntities(tag(b, 'description')));
    // Google News snippets often only repeat "headline + publisher": drop those, they add no facts
    if (similarity(snippet, title + ' ' + publisher) > 0.7) snippet = '';
    all.push({
      title, publisher, link,
      date: isNaN(pub.getTime()) ? null : pub.toISOString(),
      snippet: snippet.slice(0, 400),
      feed_query: feed.query,
    });
  }
});

// ---------- filter: newest first, brand-safe, not posted before, no near-duplicates ----------
const cutoff = Date.now() - c.LOOKBACK_DAYS * 864e5;
all.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
const kept = [];
for (const a of all) {
  if (!a.title || !a.link) continue;
  if (a.date && Date.parse(a.date) < cutoff) { stats.too_old++; continue; }
  const text = a.title + ' ' + a.snippet;
  if (findKeyword(text, c.BLOCKED_KEYWORDS)) { stats.blocked_topic++; continue; }
  if (findKeyword(text + ' ' + a.publisher, c.COMPETITORS)) { stats.competitor++; continue; }
  if (usedUrls.has(a.link) || pastTitles.some(t => similarity(t, a.title) >= 0.6)) { stats.already_posted++; continue; }
  if (kept.some(k => k.link === a.link || similarity(k.title, a.title) >= 0.5)) { stats.duplicate++; continue; }
  kept.push(a);
  if (kept.length >= c.MAX_CANDIDATES) break;
}
kept.forEach((a, i) => { a.id = 'N' + (i + 1); });
stats.kept = kept.length;

if (!kept.length) {
  throw new Error('No usable property news this week. Stats: ' + JSON.stringify(stats) +
    ' | Feed errors: ' + JSON.stringify(feedErrors));
}

return [{
  json: {
    articles: kept,
    stats,
    feed_errors: feedErrors,
    recent_hooks: past.slice(-10).map(r => r.hook).filter(Boolean),
  },
}];

//__HELPERS__
// Validate the editor's picks against the real article list (the model cannot invent an article),
// and enforce "one post per content pillar" in code, not only in the prompt.
const c = $('Config').first().json;
const { articles } = $('Parse, clean & dedupe news').first().json;
const byId = Object.fromEntries(articles.map(a => [a.id, a]));

const out = parseJson(llmText($input.first().json));
const seenArticles = new Set();
const seenPillars = new Set();
const picks = [];
for (const p of out.picks || []) {
  const article = byId[String(p.article_id || '').replace(/[\[\]\s]/g, '')];
  if (!article || seenArticles.has(article.id) || seenPillars.has(p.content_pillar)) continue;
  seenArticles.add(article.id);
  seenPillars.add(p.content_pillar);
  picks.push({ pick: p, article });
  if (picks.length >= c.POSTS_PER_WEEK) break;
}
if (!picks.length) {
  throw new Error('Story editor returned no valid picks: ' + JSON.stringify(out).slice(0, 300));
}
return picks.map((x, i) => ({ json: { post_no: i + 1, ...x, editor_note: out.skipped_note || '' } }));

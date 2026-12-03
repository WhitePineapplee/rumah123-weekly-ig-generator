//__HELPERS__
// Deterministic quality gate. LLM reviewers can miscount words or miss an invented number,
// so the hard rules are re-checked in code. Nothing is ever published automatically:
// every post gets a status for the human editor ("READY FOR REVIEW" or "NEEDS FIX").
const IMAGE_TEMPLATE = __PROMPT_image__;

const c = $('Config').first().json;
const ctx = $('Build reviewer request').all();
const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const runYear = String(c.RUN_DATE).slice(0, 4);

const countWords = s => s.split(/\s+/).filter(w => w && !w.startsWith('#') && /[\p{L}\p{N}]/u.test(w)).length;
const numbersIn = s => s.match(/\d+(?:[.,]\d+)*/g) || [];
const bare = n => n.replace(/[.,]/g, '');
const lc = s => (s || '').toLowerCase();

function normalizeTags(list) {
  const seen = new Set();
  const out = [];
  for (const raw of ['#' + c.BRAND, ...(list || [])]) {
    const t = '#' + String(raw).replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (t.length < 2 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.slice(0, c.MAX_HASHTAGS);
}

return $input.all().map((r, i) => {
  const base = ctx[i].json;
  const { article, pick, draft } = base;
  const review = parseJson(llmText(r.json));
  const autoFixes = [];

  // ---- assemble the final post (reviewer version, falling back to the draft) ----
  let hook = (review.final_hook || draft.hook || '').trim();
  let caption = (review.final_caption || draft.caption || '').trim();
  const inlineTags = caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || [];
  if (inlineTags.length) {
    caption = caption.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '$1').replace(/[ \t]+\n/g, '\n').trim();
    autoFixes.push('moved hashtags out of caption body');
  }
  if (hook && !caption.startsWith(hook)) { caption = hook + '\n\n' + caption; autoFixes.push('prepended hook'); }
  const tags = normalizeTags([...(review.final_hashtags || draft.hashtags || []), ...inlineTags.map(t => t.trim())]);

  // ---- hard checks ----
  const flags = [];
  const words = countWords(caption);
  const hookWords = countWords(caption.split('\n')[0]);
  const emojis = (caption.match(EMOJI_RE) || []).length;
  if (words < c.MIN_WORDS || words > c.MAX_WORDS) flags.push(`word count ${words} (target ${c.MIN_WORDS}-${c.MAX_WORDS})`);
  if (hookWords > c.MAX_HOOK_WORDS) flags.push(`hook has ${hookWords} words (max ${c.MAX_HOOK_WORDS})`);
  if (emojis > c.MAX_EMOJIS) flags.push(`${emojis} emojis (max ${c.MAX_EMOJIS})`);
  if (tags.length < c.MIN_HASHTAGS) flags.push(`only ${tags.length} hashtags`);

  const banned = c.BANNED_PHRASES.filter(p => lc(caption).includes(lc(p)));
  if (banned.length) flags.push('banned phrase: ' + banned.join(', '));
  const competitor = c.COMPETITORS.filter(p => lc(caption).includes(lc(p)));
  if (competitor.length) flags.push('mentions competitor: ' + competitor.join(', '));

  // Grounding: every number in the caption must also appear in the news headline/snippet
  const srcNums = new Set(numbersIn(article.title + ' ' + article.snippet).map(bare));
  const capNums = numbersIn(caption.replace(new RegExp(c.BRAND, 'gi'), ''));
  const unverified = [...new Set(capNums.filter(n => !srcNums.has(bare(n)) && bare(n) !== runYear))];
  if (unverified.length) flags.push('number not in source: ' + unverified.join(', '));

  if (article.publisher && !lc(caption).includes(lc(article.publisher).split(' ')[0]) && !/sumber\s*:/i.test(caption)) {
    flags.push('source not credited');
  }
  if (!/link\s+(di|in)\s+bio/i.test(caption)) flags.push('no link-in-bio CTA');

  const scores = review.scores || {};
  const low = Object.entries(scores).filter(([, v]) => v && Number(v.score) < 3).map(([k, v]) => `${k}=${v.score}`);
  if (low.length) flags.push('low reviewer score: ' + low.join(', '));

  const imageBody = {
    contents: [{ role: 'user', parts: [{ text: fill(IMAGE_TEMPLATE, { SCENE: draft.image_prompt || pick.angle }) }] }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '4:5' } },
  };

  return {
    json: {
      week_of: c.RUN_DATE,
      post_no: base.post_no,
      status: flags.length ? 'NEEDS FIX' : 'READY FOR REVIEW',
      quality_flags: flags.join(' | '),
      content_pillar: pick.content_pillar,
      hook,
      caption,
      hashtags: tags.join(' '),
      full_post: caption + '\n\n' + tags.join(' '),
      comment_question: draft.comment_question || '',
      alt_text: draft.alt_text || '',
      image_prompt: draft.image_prompt || '',
      source_title: article.title,
      source_publisher: article.publisher || '',
      source_url: article.link,
      source_date: (article.date || '').slice(0, 10),
      angle: pick.angle,
      review_scores: Object.entries(scores).map(([k, v]) => `${k} ${v && v.score}`).join(' · '),
      review_changes: [review.changes_made, ...autoFixes].filter(Boolean).join(' / '),
      word_count: words,
      model_text: c.TEXT_MODEL,
      image_body: imageBody,
    },
  };
});

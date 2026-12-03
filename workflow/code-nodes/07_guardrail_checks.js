// n8n Code node: "Guardrail checks" (copied from the workflow export by sync_from_workflow.py)
// ---------- shared helpers (the same block is repeated in each Code node that needs it) ----------
function fill(tpl, vars) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
// Curly braces inside prompt text can break LangChain prompt templates in the LLM node,
// so any value that goes into a prompt is cleaned first.
function clean(v) {
  return String(v == null ? '' : v).replace(/\{/g, '(').replace(/\}/g, ')');
}
function cleanVars(vars) {
  return Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, clean(v)]));
}
function ruleVars(c) {
  return {
    LANGUAGE: c.CAPTION_LANGUAGE, MIN_WORDS: c.MIN_WORDS, MAX_WORDS: c.MAX_WORDS,
    MAX_HOOK_WORDS: c.MAX_HOOK_WORDS, MAX_EMOJIS: c.MAX_EMOJIS,
    MIN_HASHTAGS: c.MIN_HASHTAGS, MAX_HASHTAGS: c.MAX_HASHTAGS,
  };
}
function sourceVars(article) {
  return {
    TITLE: article.title,
    PUBLISHER: article.publisher || 'unknown',
    DATE: (article.date || '').slice(0, 10) || 'unknown',
    SNIPPET: article.snippet || '(no snippet available: use the headline only)',
  };
}
// Output of a Basic LLM Chain node -> plain text
function llmText(j) {
  if (!j) throw new Error('Empty response from the LLM node');
  if (j.error) throw new Error('LLM node error: ' + JSON.stringify(j.error).slice(0, 300));
  const t = j.text !== undefined ? j.text : j.output;
  if (t === undefined) throw new Error('LLM node returned no text: ' + JSON.stringify(j).slice(0, 300));
  return typeof t === 'string' ? t : JSON.stringify(t);
}
// Tolerant JSON parse: strips ``` fences, falls back to the first {...} block
function parseJson(text) {
  const t = (text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch (e) {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e2) { /* fall through */ } }
    throw new Error('Model did not return valid JSON. First 300 chars: ' + t.slice(0, 300));
  }
}
// -------------------------------------------------------------------------------------------
// Deterministic quality gate. LLM reviewers can miscount words or miss an invented number,
// so the hard rules are re-checked in code. Nothing is ever published automatically:
// every post gets a status for the human editor ("READY FOR REVIEW" or "NEEDS FIX").
const IMAGE_TEMPLATE = "Create a photo-realistic, warm and optimistic image for an Instagram feed post (4:5 portrait) by an Indonesian property platform.\nScene: {{SCENE}}\nStyle: natural daylight, clean modern composition, authentic Indonesian setting (for example Jabodetabek housing, apartments, neighbourhoods), soft colours, editorial quality.\nLeave calm empty space in the top third for a headline that a designer will add later.\nStrict rules: no text, letters, numbers, signs, logos, watermarks or brand names anywhere in the image; no recognisable real people or public figures; no identifiable real buildings or developments.";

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
  // accepts "link in bio", "link in our bio", "link di bio", "bio link"
  if (!/link\s+(?:di|in)\s+(?:our\s+|my\s+|the\s+)?bio|bio\s+link/i.test(caption)) flags.push('no link-in-bio CTA');

  // Reviewer scores describe the DRAFT (before the rewrite), so they are info only.
  const scores = review.scores || {};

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

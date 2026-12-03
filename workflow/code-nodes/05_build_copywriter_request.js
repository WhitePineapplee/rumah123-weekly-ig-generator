// n8n Code node: "Build copywriter request" (copied from the workflow export by sync_from_workflow.py)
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
// Prepares the values for Prompt 2 (copywriter), one item per picked story.
// The prompt itself is written in the "Gemini: write caption" LLM node (prompts/02_copywriter.md).
const c = $('Config').first().json;
const news = $('Parse, clean & dedupe news').first().json;
const items = $input.all();
const recentHooks = (news.recent_hooks || []).map(h => '- ' + h).join('\n') || '- (none yet)';

return items.map((it, i) => {
  const { pick, article } = it.json;
  const otherAngles = items.filter((_, j) => j !== i)
    .map(o => `- ${o.json.pick.content_pillar}: ${o.json.pick.angle}`).join('\n') || '- (none)';
  const vars = cleanVars({
    ...ruleVars(c),
    ...sourceVars(article),
    PILLAR: pick.content_pillar,
    ANGLE: pick.angle,
    WHY: pick.why_it_matters,
    OTHER_ANGLES: otherAngles,
    RECENT_HOOKS: recentHooks,
  });
  return { json: { ...it.json, vars } };
});

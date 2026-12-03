//__HELPERS__
// Parses each draft caption and prepares the values for Prompt 3 (brand & compliance reviewer).
// The prompt itself is written in the "Gemini: review & rewrite" LLM node (prompts/03_brand_reviewer.md).
const c = $('Config').first().json;
const ctx = $('Build copywriter request').all(); // same order as the LLM node output

return $input.all().map((r, i) => {
  const { vars: _copyVars, ...base } = ctx[i].json;
  const draft = parseJson(llmText(r.json));
  const vars = cleanVars({
    ...ruleVars(c),
    ...sourceVars(base.article),
    HOOK: draft.hook || '',
    CAPTION: draft.caption || '',
    HASHTAGS: (draft.hashtags || []).join(' '),
  });
  return { json: { ...base, draft, vars } };
});

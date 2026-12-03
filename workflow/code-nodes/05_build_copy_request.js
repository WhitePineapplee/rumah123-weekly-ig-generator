//__HELPERS__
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

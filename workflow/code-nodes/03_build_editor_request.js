//__HELPERS__
// Prepares the values for Prompt 1 (story editor). The prompt itself is written in the
// "Gemini: pick stories" LLM node (full text also in prompts/01_story_editor.md).
const c = $('Config').first().json;
const { articles } = $input.first().json;
const posts = Math.min(c.POSTS_PER_WEEK, articles.length);

const list = articles.map(a =>
  `[${a.id}] ${a.title} | ${a.publisher || 'unknown'} | ${(a.date || '').slice(0, 10)}` +
  (a.snippet ? ` | ${a.snippet}` : '')).join('\n');

const vars = cleanVars({ ...ruleVars(c), RUN_DATE: c.RUN_DATE, POSTS: posts, ARTICLE_LIST: list });
return [{ json: { vars, posts_requested: posts } }];

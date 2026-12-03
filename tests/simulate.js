// Offline test of every Code node in the exported workflow.
// It replays the workflow order with FAKE fixtures (tests/fixtures.js) in place of the
// HTTP / Google nodes, so the parsing, filtering and guardrail logic can be checked without
// API keys. Run:  node tests/simulate.js
const fs = require('fs');
const path = require('path');
const fx = require('./fixtures');

const wf = JSON.parse(fs.readFileSync(path.join(__dirname, '../workflow/rumah123_weekly_ig_generator.json'), 'utf8'));
const codeOf = name => wf.nodes.find(n => n.name === name).parameters.jsCode;
const outputs = {};

function run(name, input) {
  const $ = ref => {
    if (!(ref in outputs)) throw new Error(`Referenced node "${ref}" is unexecuted`);
    return { all: () => outputs[ref], first: () => outputs[ref][0] };
  };
  const $input = { all: () => input, first: () => input[0] };
  const fn = new Function('$', '$input', 'Buffer', codeOf(name));
  outputs[name] = fn($, $input, Buffer);
  return outputs[name];
}
const set = (name, items) => { outputs[name] = items; return items; };
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  -', msg); };

// 1. config + memory
const cfg = run('Config', [{ json: {} }])[0].json;
cfg.RUN_DATE = fx.RUN_DATE; // freeze date for the fixtures
set('Read past posts', fx.pastRows.map(json => ({ json })));

// 2. news
const feeds = run('Build feed list', outputs['Read past posts']);
assert(feeds.length === 3 && feeds[0].json.url.includes('when%3A7d'), 'feed list builds 3 Google News URLs');
set('Fetch Google News RSS', fx.rssResponses(feeds.length));
const news = run('Parse, clean & dedupe news', outputs['Fetch Google News RSS'])[0].json;
console.log('     stats:', JSON.stringify(news.stats), 'feed_errors:', news.feed_errors.length);
const titles = news.articles.map(a => a.title);
assert(!titles.some(t => /KPK/.test(t)), 'blocked topic (KPK) removed');
assert(!titles.some(t => /Lamudi/i.test(t)), 'competitor headline removed');
assert(!titles.some(t => /Tol Jakarta-Cikampek lama/.test(t)), 'article older than 7 days removed');
assert(titles.filter(t => /suku bunga KPR/i.test(t)).length === 1, 'near-duplicate headlines collapsed');
assert(!titles.some(t => /posted last week/i.test(t)), 'already-posted story skipped (memory)');
assert(news.articles.every(a => !a.title.endsWith(' - ' + a.publisher)), 'publisher suffix stripped from titles');
assert(news.feed_errors.length === 1, 'failed feed reported, run continues');

// Every {{ $json.vars.X }} used by an LLM node's prompt must exist in the vars its Code node prepared
function checkPrompt(llmNode, items) {
  const n = wf.nodes.find(x => x.name === llmNode).parameters;
  const tpl = n.text + n.messages.messageValues[0].message;
  const used = [...tpl.matchAll(/\{\{ \$json\.vars\.(\w+) \}\}/g)].map(m => m[1]);
  const missing = items.flatMap(it => used.filter(k => !(k in it.json.vars)));
  const braces = items.some(it => Object.values(it.json.vars).some(v => /[{}]/.test(v)));
  assert(used.length > 0 && !missing.length && !braces, `${llmNode}: all ${new Set(used).size} prompt variables provided, no braces in values` + (missing.length ? ' MISSING ' + missing : ''));
}

// 3. editor
const edItems = run('Build editor request', outputs['Parse, clean & dedupe news']);
checkPrompt('Gemini: pick stories', edItems);
set('Gemini: pick stories', [{ json: fx.chainJson(fx.editorOutput(news.articles), true) }]);
const picks = run('Parse picks', outputs['Gemini: pick stories']);
assert(picks.length === 3, 'invalid id and duplicate pillar rejected, 3 valid picks kept');

// 4. copywriter -> reviewer
const copyReq = run('Build copywriter request', picks);
checkPrompt('Gemini: write caption', copyReq);
assert(copyReq[0].json.vars.OTHER_ANGLES.split('\n').length === 2, 'copywriter sees the other 2 angles');
set('Gemini: write caption', copyReq.map((_, i) => ({ json: fx.chainJson(fx.copyOutput(i)) })));
const revReq = run('Build reviewer request', outputs['Gemini: write caption']);
checkPrompt('Gemini: review & rewrite', revReq);
assert(revReq.length === 3 && revReq[0].json.draft.hook, 'reviewer requests built with drafts');
set('Gemini: review & rewrite', revReq.map((_, i) => ({ json: fx.chainJson(fx.reviewOutput(i, picks[i].json.article)) })));
const final = run('Guardrail checks', outputs['Gemini: review & rewrite']).map(i => i.json);
final.forEach(p => console.log(`     post ${p.post_no}: ${p.status} | ${p.word_count} words | flags: ${p.quality_flags || '-'}`));
assert(final[0].status === 'READY FOR REVIEW', 'clean caption passes');
assert(/number not in source: 4,5/.test(final[1].quality_flags), 'invented number is flagged');
assert(/banned phrase: dijamin/.test(final[2].quality_flags), 'guarantee language is flagged');
assert(final.every(p => p.hashtags.startsWith('#Rumah123')), '#Rumah123 always first hashtag');
assert(!/#\w/.test(final[0].caption), 'hashtags moved out of caption body');

// 5. images -> outputs
set('Gemini: generate image', fx.imageResponses());
const rows = run('Attach image or placeholder', outputs['Gemini: generate image']);
assert(rows[0].binary.image.mimeType === 'image/png', 'AI image converted to binary');
assert(rows[2].binary.image.mimeType === 'image/svg+xml' && /placeholder/.test(rows[2].json.image_status), 'failed image -> placeholder card');
assert(!('image_body' in rows[0].json), 'request body not written to the sheet');
const header = fs.readFileSync(path.join(__dirname, '../templates/content_calendar_header.csv'), 'utf8').trim().split(',');
assert(JSON.stringify(Object.keys(rows[0].json).sort()) === JSON.stringify([...header].sort()), 'sheet row keys match the template header exactly');
const digest = run('Build email digest', rows)[0];
assert(digest.json.attachment_names === 'post_1,post_2,post_3', 'digest has 3 attachments');
assert(digest.json.publishable_count === 1 && /Post 1:/.test(digest.json.approval_message), 'approval email lists only READY posts with an AI image');
fs.writeFileSync(path.join(__dirname, 'last_digest_preview.html'), digest.json.html);

// 6. after approval: only publishable posts go to Instagram
const pub = run('Prepare approved posts', [{ json: { data: { approved: true } } }]);
assert(pub.length === 1 && pub[0].json.post_no === 1 && pub[0].binary.image.mimeType === 'image/png', 'only post 1 (READY + AI image) is sent to Upload-Post');
assert(pub[0].json.caption.endsWith('#KPRRumah') || /#Rumah123/.test(pub[0].json.caption), 'published caption includes hashtags');
assert(pub[0].json.photo === 'image' && pub[0].json.image_type === 'ai_image', 'AI image is sent as binary field "image"');

// 7. free tier without image quota: READY post falls back to a JPEG text card URL
const noAi = rows.map(r => ({ json: r.json, binary: rows[2].binary })); // every post gets the SVG placeholder
set('Attach image or placeholder', noAi);
const digest2 = run('Build email digest', noAi)[0].json;
const pub2 = run('Prepare approved posts', [{ json: { data: { approved: true } } }]);
assert(digest2.publishable_count === 1 && /text card/.test(digest2.approval_message) && /placehold\.co/.test(digest2.html), 'no AI image: approval email offers the READY post with a text card preview');
assert(pub2.length === 1 && pub2[0].json.image_type === 'text_card' && /^https:\/\/placehold\.co\/1080x1350\/.+\/jpg\?/.test(pub2[0].json.photo) && !pub2[0].binary, 'text card is a 1080x1350 JPEG URL, never the SVG');
const up = wf.nodes.find(n => n.name === 'Upload to Instagram (Upload-Post)');
assert(up.parameters.photos === '={{ $json.photo }}', 'Upload-Post sends $json.photo (binary name or URL)');
assert(up.parameters.platform.includes('instagram'), 'Upload-Post node targets Instagram');
console.log(process.exitCode ? '\nSOME CHECKS FAILED' : '\nALL CHECKS PASSED (fixtures are fake; real outputs live in /outputs)');

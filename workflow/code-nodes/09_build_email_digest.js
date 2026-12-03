// n8n Code node: "Build email digest" (copied from the workflow export by sync_from_workflow.py)
// One review email per week with every draft + its image attached (post_1, post_2, ...).
const c = $('Config').first().json;
const items = $input.all();
const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const useCard = c.TEXT_CARD_FALLBACK !== false;
const hasAi = it => !!(it.binary && it.binary.image && it.binary.image.mimeType !== 'image/svg+xml');
// Fallback visual: a plain JPEG text card (hook on a warm background) rendered by placehold.co.
// Used when no AI image is available, e.g. the Gemini free tier has no image-generation quota.
function cardUrl(hook) {
  const words = String(hook || '').replace(/[^\p{L}\p{N}\s,.?!'’%-]/gu, '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 16) { if (line) lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return 'https://placehold.co/1080x1350/F4EFE8/1F2937/jpg?font=montserrat&text=' +
    encodeURIComponent(lines.slice(0, 6).join('\\n'));
}

const binary = {};
const names = [];
for (const it of items) {
  if (it.binary && it.binary.image) {
    const key = 'post_' + it.json.post_no;
    binary[key] = it.binary.image;
    names.push(key);
  }
}

const cards = items.map(it => {
  const p = it.json;
  const ok = p.status === 'READY FOR REVIEW';
  return `
<div style="margin:0 0 24px 0">
  <h3 style="margin:0 0 6px 0">Post ${p.post_no} · ${esc(p.content_pillar)} ·
    <span style="color:${ok ? '#15803d' : '#b45309'}">${esc(p.status)}</span></h3>
  ${p.quality_flags ? `<p style="color:#b45309;margin:4px 0"><b>Flags:</b> ${esc(p.quality_flags)}</p>` : ''}
  <pre style="white-space:pre-wrap;font-family:inherit;background:#f6f6f6;padding:12px;border-radius:8px">${esc(p.full_post)}</pre>
  <p style="margin:4px 0"><b>Source:</b> <a href="${esc(p.source_url)}">${esc(p.source_title)}</a> (${esc(p.source_publisher)}, ${esc(p.source_date)})</p>
  <p style="margin:4px 0"><b>Reviewer scores:</b> ${esc(p.review_scores)}<br>
     <b>What the reviewer changed:</b> ${esc(p.review_changes)}<br>
     <b>Alt text:</b> ${esc(p.alt_text)}<br>
     <b>Image:</b> ${esc(p.image_status)} — attached as post_${p.post_no}</p>
  ${!hasAi(it) && useCard && ok ? `<p style="margin:4px 0"><b>Will be published with this text card</b> (no AI image):<br>
     <img src="${esc(cardUrl(p.hook))}" width="216" height="270" alt="text card preview" style="border:1px solid #ddd"></p>` : ''}
</div>`;
}).join('<hr>');

const ready = items.filter(i => i.json.status === 'READY FOR REVIEW').length;
const html = `
<div style="font-family:Arial,sans-serif;max-width:720px">
  <h2>${esc(c.BRAND)} · Weekly Instagram drafts · week of ${esc(c.RUN_DATE)}</h2>
  <p>${items.length} drafts generated from this week's property news (${ready} ready for review,
     ${items.length - ready} need a fix). Nothing has been published.
     Approve or edit them in the <a href="${esc(c.CONTENT_CALENDAR_URL)}">content calendar</a>.</p>
  <hr>${cards}
</div>`;

// Text for the separate approval email (Gmail "send and wait for approval").
// Only READY posts can be published, with their AI image or (fallback) a JPEG text card.
// NEEDS FIX posts never are.
const publishable = items.filter(i => i.json.status === 'READY FOR REVIEW' && (hasAi(i) || useCard));
const approval_message = publishable.length
  ? `Week of ${c.RUN_DATE}: approve to publish these ${publishable.length} post(s) to Instagram (@${c.UPLOAD_POST_USER} via Upload-Post).\n\n` +
    publishable.map(i => `Post ${i.json.post_no}: ${i.json.hook} (${hasAi(i) ? 'AI image' : 'text card'})`).join('\n') +
    `\n\nFull captions and images are in the review email "${c.BRAND} · Weekly Instagram drafts". ` +
    `Posts marked NEEDS FIX are never published.`
  : '';

return [{
  json: {
    subject: `[${c.BRAND} IG drafts] Week of ${c.RUN_DATE}: ${ready}/${items.length} ready for review`,
    html,
    attachment_names: names.join(','),
    publishable_count: publishable.length,
    approval_message,
  },
  binary,
}];

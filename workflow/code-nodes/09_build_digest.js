// One review email per week with every draft + its image attached (post_1, post_2, ...).
const c = $('Config').first().json;
const items = $input.all();
const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const binary = {};
const names = [];
for (const it of items) {
  if (it.binary && it.binary.image) {
    const key = 'post_' + it.json.post_no;
    binary[key] = it.binary.image;
    names.push(key);
  }
}

const cards = items.map(({ json: p }) => {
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
// Only READY posts with a real AI image can be published; placeholders and NEEDS FIX posts never are.
const publishable = items.filter(i => i.json.status === 'READY FOR REVIEW' && i.binary && i.binary.image &&
  i.binary.image.mimeType !== 'image/svg+xml');
const approval_message = publishable.length
  ? `Week of ${c.RUN_DATE}: approve to publish these ${publishable.length} post(s) to Instagram (@${c.UPLOAD_POST_USER} via Upload-Post).\n\n` +
    publishable.map(i => `Post ${i.json.post_no}: ${i.json.hook}`).join('\n') +
    `\n\nFull captions and images are in the review email "${c.BRAND} · Weekly Instagram drafts". ` +
    `Posts marked NEEDS FIX or without an AI image are never published automatically.`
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

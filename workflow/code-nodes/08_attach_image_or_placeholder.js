// n8n Code node: "Attach image or placeholder" (copied from the workflow export by sync_from_workflow.py)
// Turn the Gemini image (base64) into an n8n binary file. If images are switched off, the quota
// ran out, or the model returned no image, attach a simple placeholder card instead so the run
// still finishes and the editor can review the caption.
const c = $('Config').first().json;
const posts = $('Guardrail checks').all().map(i => i.json);

let imageResponses = [];
try { imageResponses = $('Gemini: generate image').all().map(i => i.json); } catch (e) { imageResponses = []; }

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function wrap(text, maxChars) {
  const lines = [];
  let line = '';
  for (const w of String(text).split(/\s+/)) {
    if ((line + ' ' + w).trim().length > maxChars) { if (line) lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
}
function placeholderSvg(p) {
  const lines = wrap(p.hook, 20);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
<rect width="1080" height="1350" fill="#F4EFE8"/>
<rect x="60" y="60" width="960" height="1230" rx="40" fill="#FFFFFF"/>
<text x="120" y="190" font-family="Arial, sans-serif" font-size="32" fill="#8A8A8A">DRAFT VISUAL · ${esc(p.content_pillar)}</text>
${lines.map((l, i) => `<text x="120" y="${380 + i * 100}" font-family="Arial, sans-serif" font-size="80" font-weight="700" fill="#1F2937">${esc(l)}</text>`).join('\n')}
<text x="120" y="1210" font-family="Arial, sans-serif" font-size="30" fill="#8A8A8A">Sumber: ${esc(p.source_publisher)}</text>
</svg>`;
}

return posts.map((p, i) => {
  const { image_body: _unused, ...row } = p;
  const res = imageResponses[i];
  let binary;
  let imageStatus;

  const parts = (res && res.candidates && res.candidates[0] && res.candidates[0].content && res.candidates[0].content.parts) || [];
  const img = parts.map(x => x.inlineData || x.inline_data).find(Boolean);

  if (img && img.data) {
    const mime = img.mimeType || img.mime_type || 'image/png';
    const ext = mime.split('/')[1] || 'png';
    binary = { image: { data: img.data, mimeType: mime, fileExtension: ext, fileName: `${p.week_of}_post-${p.post_no}.${ext}` } };
    imageStatus = 'AI generated (' + c.IMAGE_MODEL + ')';
  } else {
    const reason = !c.GENERATE_IMAGES ? 'images switched off'
      : res && res.error ? 'image model error: ' + String(res.error.message || JSON.stringify(res.error)).slice(0, 120)
      : 'no image returned';
    const svg = placeholderSvg(p);
    binary = { image: { data: Buffer.from(svg, 'utf8').toString('base64'), mimeType: 'image/svg+xml', fileExtension: 'svg', fileName: `${p.week_of}_post-${p.post_no}_placeholder.svg` } };
    imageStatus = 'placeholder (' + reason + ')';
  }

  return {
    json: {
      ...row,
      image_status: imageStatus,
      model_image: c.GENERATE_IMAGES ? c.IMAGE_MODEL : '',
      created_at: new Date().toISOString(),
    },
    binary,
  };
});

// n8n Code node: "Prepare approved posts" (copied from the workflow export by sync_from_workflow.py)
// Runs only after the reviewer clicked "Publish to Instagram" in the approval email.
// One item per publishable post: status READY FOR REVIEW + an image Instagram accepts:
//   - the AI image (binary "image"), or
//   - if there is no AI image and TEXT_CARD_FALLBACK is on: a JPEG text card (URL).
// NEEDS FIX posts are never published. "photo" is what the Upload-Post node sends.
const c = $('Config').first().json;
const useCard = c.TEXT_CARD_FALLBACK !== false;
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

return $('Attach image or placeholder').all()
  .filter(r => r.json.status === 'READY FOR REVIEW')
  .map(r => {
    const hasAi = !!(r.binary && r.binary.image && r.binary.image.mimeType !== 'image/svg+xml');
    if (!hasAi && !useCard) return null;
    const item = {
      json: {
        post_no: r.json.post_no,
        week_of: r.json.week_of,
        caption: r.json.full_post, // caption + hashtags, exactly as reviewed
        source_url: r.json.source_url,
        image_type: hasAi ? 'ai_image' : 'text_card',
        photo: hasAi ? 'image' : cardUrl(r.json.hook), // binary field name, or image URL
      },
    };
    if (hasAi) item.binary = { image: r.binary.image };
    return item;
  })
  .filter(Boolean);

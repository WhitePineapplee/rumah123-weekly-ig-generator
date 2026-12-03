// Runs only after the reviewer clicked "Approve" in the approval email.
// Re-builds one item per publishable post (caption + image binary) for the Instagram upload.
const rows = $('Attach image or placeholder').all();

return rows
  .filter(r => r.json.status === 'READY FOR REVIEW' && r.binary && r.binary.image &&
    r.binary.image.mimeType !== 'image/svg+xml')
  .map(r => ({
    json: {
      post_no: r.json.post_no,
      week_of: r.json.week_of,
      caption: r.json.full_post, // caption + hashtags, exactly as reviewed
      source_url: r.json.source_url,
    },
    binary: { image: r.binary.image },
  }));

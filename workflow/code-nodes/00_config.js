// n8n Code node: "Config" (copied from the workflow export by sync_from_workflow.py)
// =====================================================================
//  CONFIG — the only node you normally need to edit.
//  Every other node reads its settings from here with $('Config').
// =====================================================================
const config = {
  BRAND: 'Rumah123',
  POSTS_PER_WEEK: 3,
  LOOKBACK_DAYS: 7,
  CAPTION_LANGUAGE: 'natural, friendly English written for an Indonesian audience',

  // Gemini models: copy the exact model id from Google AI Studio (ai.google.dev).
  // TEXT_MODEL is used by the 3 "Gemini model" chat sub-nodes, IMAGE_MODEL by the image node.
  TEXT_MODEL: 'gemini-2.5-flash',
  IMAGE_MODEL: 'gemini-2.5-flash-image',
  GENERATE_IMAGES: true, // false = skip the image model and attach a placeholder card
  TEXT_CARD_FALLBACK: true, // no AI image (the free tier has no image quota) = publish a JPEG text card

  // Where the drafts go
  REVIEWER_EMAIL: 'your.email@example.com',
  CONTENT_CALENDAR_URL: 'https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit',

  // Publishing to Instagram (only after a human clicks "Approve" in the approval email)
  PUBLISH_TO_INSTAGRAM: true,      // false = stop after the review email
  UPLOAD_POST_USER: 'rumah123-test', // the profile name you created in Upload-Post
  APPROVAL_WAIT_HOURS: 48,         // no answer within this time = nothing is published

  // Caption rules (same limits as my Section 1 brief)
  MIN_WORDS: 90,
  MAX_WORDS: 150,
  MAX_HOOK_WORDS: 10,
  MAX_EMOJIS: 4,
  MIN_HASHTAGS: 5,
  MAX_HASHTAGS: 6,

  // Google News RSS searches (Indonesian edition). "when:<LOOKBACK_DAYS>d" is added automatically.
  NEWS_QUERIES: [
    'properti OR "harga rumah" OR "pasar properti"',
    'KPR OR "suku bunga KPR" OR "rumah subsidi"',
    '"rumah pertama" OR "beli rumah" OR "sewa rumah" OR apartemen',
  ],
  MAX_CANDIDATES: 40, // how many cleaned headlines the editor model sees

  // Brand-safety filters applied in code BEFORE any AI call
  BLOCKED_KEYWORDS: [
    'korupsi', 'kpk', 'tersangka', 'ditangkap', 'terdakwa', 'pembunuhan', 'tewas',
    'korban jiwa', 'kebakaran', 'narkoba', 'judi', 'pilkada', 'pemilu', 'partai', 'gosip',
  ],
  COMPETITORS: [
    'lamudi', 'olx', 'pinhome', 'mamikos', 'travelio', 'rumahku', 'propertyguru', 'dot property',
  ],
  BANNED_PHRASES: [
    'dijamin', 'pasti disetujui', 'pasti cair', 'pasti untung', 'pasti naik', 'tanpa risiko',
    'bebas risiko', 'bakal nyesel', 'guaranteed', 'risk-free', '100% approved',
  ],
};

config.RUN_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
return [{ json: config }];

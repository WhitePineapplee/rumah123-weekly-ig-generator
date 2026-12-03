// FAKE TEST DATA ONLY. Headlines, publishers ("Contoh News", "Media Uji") and captions below are
// invented to exercise the code paths (filters, dedupe, guardrails). They are not real news and
// not real workflow output. Real outputs from live runs are in /outputs.
const RUN_DATE = '2026-12-07';
const daysAgo = d => new Date(Date.now() - d * 864e5).toUTCString();

const item = (title, publisher, d, link) => `
<item><title>${title} - ${publisher}</title><link>${link}</link>
<guid isPermaLink="false">${link}</guid><pubDate>${daysAgo(d)}</pubDate>
<description>&lt;a href="${link}"&gt;${title}&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;${publisher}&lt;/font&gt;</description>
<source url="https://example.com">${publisher}</source></item>`;

const feedA = `<?xml version="1.0"?><rss><channel><title>A</title>
${item('Harga rumah seken di Jabodetabek naik tipis kuartal ini', 'Contoh News', 1, 'https://example.com/a1')}
${item('Pemerintah tambah kuota rumah subsidi untuk 2027', 'Media Uji', 2, 'https://example.com/a2')}
${item('KPK periksa pejabat terkait proyek perumahan', 'Media Uji', 1, 'https://example.com/a3')}
${item('Tol Jakarta-Cikampek lama ditutup sementara', 'Media Uji', 20, 'https://example.com/a4')}
${item('5 dokumen yang wajib dicek sebelum tanda tangan PPJB', 'Contoh News', 3, 'https://example.com/a5')}
</channel></rss>`;

const feedB = `<?xml version="1.0"?><rss><channel><title>B</title>
${item('Bank A turunkan suku bunga KPR untuk pembeli rumah pertama', 'Contoh News', 1, 'https://example.com/b1')}
${item('Bank A pangkas suku bunga KPR pembeli rumah pertama', 'Portal Lain', 1, 'https://example.com/b2')}
${item('Lamudi rilis laporan pencarian rumah terbaru', 'Media Uji', 2, 'https://example.com/b3')}
${item('Story posted last week about LRT', 'Media Uji', 4, 'https://example.com/b4')}
${item('Stasiun MRT baru dorong minat hunian di koridor selatan', 'Media Uji', 2, 'https://example.com/b5')}
</channel></rss>`;

const rssResponses = () => [
  { json: { data: feedA } },
  { json: { data: feedB } },
  { json: { error: { message: 'timeout of 30000ms exceeded' } } }, // one feed fails
];

const pastRows = [
  { source_url: 'https://example.com/old', source_title: 'Story posted last week about LRT', hook: 'Naik LRT, cari rumah jadi lebih gampang?' },
];

// Basic LLM Chain output shape: { text: '...' } (sometimes wrapped in ```json fences)
const chainJson = (obj, fenced) => ({ text: fenced ? '```json\n' + JSON.stringify(obj) + '\n```' : JSON.stringify(obj) });
const find = (articles, re) => articles.find(a => re.test(a.title)).id;

const editorOutput = articles => ({
  picks: [
    { article_id: find(articles, /suku bunga KPR/), content_pillar: 'kpr_finance', angle: 'a', why_it_matters: 'b', key_fact: 'c' },
    { article_id: 'N99', content_pillar: 'market_trend', angle: 'invented article', why_it_matters: 'x', key_fact: 'x' },
    { article_id: find(articles, /kuota rumah subsidi/), content_pillar: 'kpr_finance', angle: 'duplicate pillar', why_it_matters: 'x', key_fact: 'x' },
    { article_id: find(articles, /kuota rumah subsidi/), content_pillar: 'policy_subsidy', angle: 'a', why_it_matters: 'b', key_fact: 'c' },
    { article_id: find(articles, /PPJB/), content_pillar: 'buyer_tips', angle: 'a', why_it_matters: 'b', key_fact: 'c' },
  ],
  skipped_note: 'test',
});

const body = [
  'Ada kabar yang bikin calon pembeli rumah pertama bisa sedikit lega minggu ini.',
  '• Bandingkan penawaran dari beberapa bank, jangan cuma lihat bunga di tahun pertama.',
  '• Cek juga biaya provisi, administrasi, dan asuransi supaya total biayanya jelas.',
  '• Hitung cicilan yang tetap nyaman setelah kebutuhan bulanan dan dana darurat aman.',
  'Karena punya rumah itu seru, tapi tetap harus bisa jajan kopi sesekali. ☕',
  'Kalau kamu ambil KPR, lebih pilih bunga fixed atau floating? (Fixed? Floating?) Tulis di komentar ya!',
  'Coba hitung simulasi cicilanmu di kalkulator KPR Rumah123 lewat link di bio.',
  'Sumber: Contoh News',
].join('\n\n');

const copyOutput = i => ({
  hook: 'Bunga KPR turun, ini yang perlu kamu cek dulu',
  caption: 'Bunga KPR turun, ini yang perlu kamu cek dulu\n\n' + body,
  hashtags: ['#KPR', '#RumahPertama', '#TipsProperti', '#BeliRumah', '#Rumah123'],
  comment_question: 'Fixed atau floating?',
  image_prompt: 'Young Indonesian couple reviewing a home loan brochure at a cafe table, warm light',
  alt_text: 'Pasangan muda membaca brosur KPR di meja kafe',
  facts_used: ['Bank A turunkan suku bunga KPR untuk pembeli rumah pertama'],
});

const scores = { hook: 4, brand_voice: 4, clarity: 4, comment_potential: 4, factual_grounding: 5, compliance: 2 }; // low DRAFT score must not block the fixed final caption
const reviewOutput = (i, article) => {
  let caption = 'Bunga KPR turun, ini yang perlu kamu cek dulu\n\n' + body.replace('Contoh News', article.publisher);
  if (i === 0) caption += '\n#KPR'; // hashtag inside the body -> should be moved out
  if (i === 0) caption = caption.replace('lewat link di bio', 'via the link in our bio'); // English CTA variant must pass
  if (i === 1) caption = caption.replace('sedikit lega minggu ini.', 'lega karena bunganya turun ke 4,5% minggu ini.');
  if (i === 2) caption = caption.replace('Coba hitung', 'Pengajuan dijamin lancar, coba hitung');
  return {
    scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { score: v, reason: 'test' }])),
    weakest_criterion: 'hook', changes_made: 'test rewrite',
    final_hook: 'Bunga KPR turun, ini yang perlu kamu cek dulu',
    final_caption: caption,
    final_hashtags: ['#KPR', '#RumahPertama', '#TipsProperti', '#BeliRumah', '#KPRRumah'],
  };
};

const imageResponses = () => [
  { json: { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('fakepng').toString('base64') } }] } }] } },
  { json: { candidates: [{ content: { parts: [{ text: 'here you go' }, { inlineData: { mimeType: 'image/jpeg', data: Buffer.from('fakejpg').toString('base64') } }] } }] } },
  { json: { error: { message: 'RESOURCE_EXHAUSTED: quota exceeded' } } },
];

module.exports = { RUN_DATE, rssResponses, pastRows, chainJson, editorOutput, copyOutput, reviewOutput, imageResponses };

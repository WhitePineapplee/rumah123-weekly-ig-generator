# Rumah123 · Weekly Instagram Post Generator (n8n + Gemini)

**99 Group AI Aptitude Challenge · Section 2 · Option A**

Every Monday at 08:00 WIB this n8n workflow:

1. reads the week's Indonesian property news,
2. lets an AI "editor" pick the 3 stories that matter most to Rumah123's audience,
3. writes an on-brand Instagram caption and a feed image for each story,
4. reviews every caption against a brand rubric and re-checks the hard rules in code,
5. delivers the drafts to a **Google Sheets content calendar** and **one review email**, and
6. after a reviewer clicks **"Publish to Instagram"** in an approval email, uploads the approved posts to Instagram through the verified **Upload-Post** node.

Nothing reaches Instagram without that click (see [Design decisions](#design-decisions)).

| | |
|---|---|
| Workflow file (import into n8n) | [`workflow/rumah123_weekly_ig_generator.json`](workflow/rumah123_weekly_ig_generator.json) |
| Prompts (full text) | [`prompts/`](prompts) |
| Code node source (readable copies of the Code nodes) | [`workflow/code-nodes/`](workflow/code-nodes) |
| Generated posts from live runs | [`outputs/`](outputs) |
| Offline tests of the code logic | [`tests/simulate.js`](tests/simulate.js) |
| Tools | n8n Cloud (trial), Google Gemini `gemini-2.5-flash` (Basic LLM Chain + Google Gemini Chat Model, key from Google AI Studio), Google Sheets, Gmail, Upload-Post (Instagram) |

---

## How it works

```mermaid
flowchart LR
    T1([Every Monday 08:00 WIB]) --> C[Config]
    T2([Manual test run]) --> C
    C --> M[(Read past posts<br/>Google Sheets)]
    M --> F[Build feed list<br/>3 Google News searches]
    F --> R[Fetch RSS<br/>HTTP Request]
    R --> P[Parse, clean & dedupe<br/>code, no AI]
    P --> E{{LLM chain + Gemini<br/>story editor: pick 3}}
    E --> V[Parse picks<br/>validate ids & pillars]
    V --> W{{LLM chain + Gemini<br/>copywriter, 1 per post}}
    W --> RV{{LLM chain + Gemini<br/>reviewer: score & rewrite}}
    RV --> G[Guardrail checks<br/>code re-verifies hard rules]
    G --> I{Generate images?}
    I -- yes --> IMG{{Gemini image model<br/>4:5, no text}}
    I -- no --> A
    IMG --> A[Attach image<br/>or placeholder card]
    A --> S[(Append to content calendar)]
    A --> D[Build email digest] --> GM[Gmail: review email<br/>drafts + images]
    GM --> PO{Publish step on?}
    PO -- yes --> AP[/Gmail: send & wait<br/>Approve / Reject/]
    AP --> OK{Approved?}
    OK -- yes --> PP[Prepare approved posts<br/>READY + AI image only] --> UP[[Upload-Post → Instagram]]
```

| # | Node | Type | What it does |
|---|---|---|---|
| 1 | Every Monday 08:00 WIB / Manual test run | Schedule (cron `0 8 * * 1`, workflow timezone Asia/Jakarta) / Manual | Weekly run; manual trigger for testing |
| 2 | Config | Code | **The only place to edit settings**: models, number of posts, language, caption limits, news queries, blocklists, publishing switch |
| 3 | Read past posts | Google Sheets | Loads earlier drafts so the workflow never re-uses a story or a hook ("memory" between weeks). *Always Output Data* is on so an empty sheet does not stop the run |
| 4 | Build feed list → Fetch Google News RSS | Code → HTTP Request | 3 Google News RSS searches (Indonesian edition, last 7 days). A failing feed is logged and skipped |
| 5 | Parse, clean & dedupe news | Code | Parses XML, strips HTML, drops old items, brand-unsafe topics (crime, corruption, politics…), competitor portals, stories already posted, and near-duplicate headlines (word-overlap similarity). Keeps the 40 newest |
| 6 | Build editor request → **Gemini: pick stories** | Code → Basic LLM Chain + *Gemini model · editor* | **Prompt 1**. Chooses 3 stories, each from a different content pillar, and writes the angle for each |
| 7 | Parse picks | Code | Parses the JSON; rejects picks whose id is not in the real article list and duplicate pillars (the model cannot invent a source) |
| 8 | Build copywriter request → **Gemini: write caption** | Code → Basic LLM Chain + *Gemini model · copywriter* | **Prompt 2**. One caption per story + image brief + alt text |
| 9 | Build reviewer request → **Gemini: review & rewrite** | Code → Basic LLM Chain + *Gemini model · reviewer* | **Prompt 3**. Scores 6 criteria 1-5, rewrites the weakest part |
| 10 | Guardrail checks | Code | Re-checks word count, hook length, emoji count, hashtags, banned phrases, competitors, link-in-bio CTA, source credit and **numbers that are not in the source**. Sets status `READY FOR REVIEW` or `NEEDS FIX` with the reasons |
| 11 | Generate images? → Gemini: generate image | IF → HTTP Request (same *Google Gemini(PaLM) Api* credential) | 4:5 image with empty space for the headline. On error it continues |
| 12 | Attach image or placeholder | Code | Base64 → n8n binary; if no image, an SVG placeholder card with the hook |
| 13 | Append to content calendar | Google Sheets | One row per draft (columns in [`templates/content_calendar_header.csv`](templates/content_calendar_header.csv)) |
| 14 | Build email digest → Email digest to reviewer | Code → Gmail | One HTML email with all drafts, flags, scores, sources and images attached |
| 15 | Publish step on? → Ask approval to publish | IF → Gmail *Send and wait for response* | Runs only if `PUBLISH_TO_INSTAGRAM` is on and at least one post is publishable. The reviewer gets **Publish to Instagram / Do not publish** buttons; no answer within `APPROVAL_WAIT_HOURS` = nothing is posted |
| 16 | Approved? → Prepare approved posts | IF → Code | Keeps only posts with status `READY FOR REVIEW` (never `NEEDS FIX`). Uses the AI image if there is one; otherwise, if `TEXT_CARD_FALLBACK` is on, a 1080×1350 JPEG text card with the hook (rendered by placehold.co). The SVG placeholder is never posted |
| 17 | Upload to Instagram (Upload-Post) | Upload-Post (n8n-verified node) | Uploads the image (binary field or card URL, via `$json.photo`) + caption to the Instagram account connected in Upload-Post. A disabled HTTP Request node next to it calls the same Upload-Post API directly as a backup |

The three text steps use n8n's **Basic LLM Chain** with a **Google Gemini Chat Model** sub-node, so the
prompts are visible on the canvas and one n8n credential (*Google Gemini(PaLM) Api*) serves every
Gemini node. The prompt fields read values that a Code node prepared just before (`{{ $json.vars.… }}`),
and the model answers in JSON that the next Code node parses and validates. Chains retry 3× with a 5 s
wait and run one item at a time with a 4 s delay to stay inside free-tier rate limits. A normal run
makes 7 text calls + 3 image calls.

---

## Prompts

The full prompts are in [`prompts/`](prompts). They are copied out of the exported workflow by
[`workflow/sync_from_workflow.py`](workflow/sync_from_workflow.py), so the files you read are exactly what ran in n8n
(`{{PLACEHOLDER}}` = a value the Code node before the LLM node prepared, `{{ $json.vars.PLACEHOLDER }}` in n8n).

| Prompt | Job | Built from |
|---|---|---|
| [01 Story editor](prompts/01_story_editor.md) | Pick 3 stories, one per content pillar, skip unsafe/irrelevant news | New for Section 2 |
| [02 Copywriter](prompts/02_copywriter.md) | Caption + image brief + alt text, using only facts from the source | My Section 1 Prompt 1 (role, brand voice, structure, constraints, silent self-check) + grounding rules |
| [03 Brand reviewer](prompts/03_brand_reviewer.md) | Score 6 criteria, rewrite the weakest | My Section 1 Prompt 2 (rubric critique → rewrite) + a new `factual_grounding` criterion |
| [04 Image](prompts/04_image.md) | Photo-style 4:5 visual, no text/logos/real people | New |

---

## Design decisions

- **Publishing is automated, the decision is not.** I studied a popular n8n news-to-social template that publishes automatically whenever its AI score is high enough. For a property platform that sells trust, I kept the automation but moved the final decision to a person: the workflow does the research, writing, checking and uploading, and the reviewer only clicks one button. Posts flagged `NEEDS FIX` or without a real image are never uploaded, even if approved.
- **Prompt chain instead of one big prompt.** Picking stories, writing, and reviewing are different jobs. Splitting them made each prompt shorter and easier to debug, and the reviewer catches more problems in text it did not write itself. This is the same chain I used by hand in Section 1 (generate → critique → rewrite), now automated.
- **Native n8n LLM nodes for text, HTTP for the image.** Basic LLM Chain + Gemini Chat Model keeps the prompts readable on the canvas and manages the API key as an n8n credential. The chat model node only returns text, so the image step calls the Gemini image model through an HTTP Request node, using the same credential, which also lets me set the 4:5 Instagram aspect ratio.
- **Code for the rules, AI for the judgement.** LLMs miscount words and sometimes "remember" a number that is not in the article. Anything that can be checked deterministically (lengths, hashtags, banned phrases, unknown numbers, competitors) is checked in the `Guardrail checks` node, and the reason is written into the sheet. Values going into prompts are cleaned of curly braces because they can break LangChain prompt templates.
- **Filter before the AI.** Blocklists, dedupe and "already posted" checks run in code before any model call, so the model sees ~40 clean headlines instead of 100+ noisy ones (cheaper, and the editor makes better choices).
- **HTTP Request + Code instead of the RSS Read node.** The RSS Read node is known to read only the first URL when it gets several input items, so I fetch each feed with HTTP Request (which runs once per item) and parse the XML in code. I use a weekly schedule instead of an RSS trigger because the brief asks for a weekly generator.
- **Upload-Post for Instagram.** The Instagram Graph API only accepts an image from a public URL, while this workflow creates the image as binary data inside n8n. Upload-Post (an n8n-verified node, usable on n8n Cloud) accepts the binary file directly and handles the Instagram login, so no image hosting is needed.
- **A fallback visual, because the free API tier cannot generate images.** In my live runs every image call returned 429: the Gemini free tier allocates no quota to image models. Instead of blocking the whole publishing flow on a paid feature, posts without an AI image fall back to a simple JPEG text card (hook on a warm background). The approval email shows a preview of the card, so the reviewer knows exactly what will be posted, and the AI image path works unchanged as soon as billing is enabled.
- **No text inside the AI image.** Image models still misspell words and Rumah123 has its own templates, so the image leaves space for a designer to add the headline.
- **Fail soft where it is safe, fail loud where it is not.** A broken feed or a failed image does not stop the run (logged + placeholder). A missing or invalid caption does stop it, with a clear error, because an empty week is better than a wrong post.

---

## Setup (about 30 minutes)

1. **Gemini API key**: create a key in Google AI Studio and note the model ids you can use (text + image). Put them in `TEXT_MODEL` / `IMAGE_MODEL` in the Config node.
2. **Google Sheet**: create a sheet and import [`templates/content_calendar_header.csv`](templates/content_calendar_header.csv) so row 1 holds the column names.
3. **Upload-Post** (only for publishing): create an account at upload-post.com, create a profile (its name goes in `UPLOAD_POST_USER`), connect an Instagram Business/Creator account, and generate an API key.
4. **n8n**: *Import from File* → `workflow/rumah123_weekly_ig_generator.json`. Install the verified **Upload Post** node if n8n asks for it.
5. **Credentials** (in n8n):
   - *Google Gemini(PaLM) Api* (API key) → the 3 `Gemini model · …` sub-nodes and the `Gemini: generate image` node
   - *Google Sheets OAuth2* → `Read past posts`, `Append to content calendar` (then pick your sheet and tab)
   - *Gmail OAuth2* → `Email digest to reviewer`, `Ask approval to publish`
   - *Upload Post API* → `Upload to Instagram (Upload-Post)`
6. **Config node**: set `REVIEWER_EMAIL`, `CONTENT_CALENDAR_URL`, `UPLOAD_POST_USER` (or `PUBLISH_TO_INSTAGRAM: false` to stop after the review email).
7. **Test workflow** (manual trigger), check the sheet and the emails, then **activate** it for the Monday schedule.

The workflow JSON is the export from my n8n Cloud instance after the live runs (personal email and spreadsheet id replaced by placeholders, no API keys inside).
To refresh the readable copies in `workflow/code-nodes/` and `prompts/` after a new export: `python workflow/sync_from_workflow.py`.
To test the code logic offline with fake data: `node tests/simulate.js` (it runs the Code nodes taken straight from the workflow JSON).

---

## Testing

`tests/simulate.js` runs every Code node of the exported workflow in Node.js with fake RSS and fake
LLM responses (clearly labelled test fixtures, not real output). It checks that: blocked topics,
competitor headlines, old items, near-duplicates and already-posted stories are removed; a failing
feed does not stop the run; every `{{ $json.vars.… }}` used in an LLM prompt is provided and contains no
curly braces; invented article ids and duplicate pillars are rejected; an invented number and guarantee
language are flagged; a failed image becomes a placeholder; the sheet row keys match the header
template exactly; and after approval only READY posts with a real AI image are sent to Instagram.

---

## Live runs

See [`outputs/`](outputs) for the drafts produced by real runs (sheet export, email screenshots, images, Instagram post links).

| Run date | Stories found → kept | Drafts | READY / NEEDS FIX | Published to IG | Notes |
|---|---|---|---|---|---|
| 2026-12-03 (final run) | see [`outputs/`](outputs) | 3 | 2 / 1 | 2 (text card) | Same day: several test runs with 1 post per run while fixing the issues below |

### What went wrong while building it, and what I changed

1. **Daily quota (429).** After 2-3 test runs I hit the Gemini free-tier limit of 20 requests per day per model: one run makes 7 text calls, and failed calls were retried 3 times. I switched to testing with 1 post per run, pinned successful LLM outputs in n8n so later nodes could be tested without new API calls, cut retries, and moved to `gemini-2.5-flash`. The weekly schedule itself needs only 7 text calls per week.
2. **Server overload (503).** `gemini-3.5-flash` returned "high demand" errors. I added retries with a longer wait and kept `gemini-2.5-flash`, which was stable.
3. **Captions came out in Indonesian** after I set the caption language to English, because every headline in the input is Indonesian. I made the language instruction explicit (copywriter: "translate the facts you use"; reviewer: "if the draft is in another language, rewrite it").
4. **My guardrail flagged every post in the first English run.** Two bugs: the link-in-bio check only matched "link in bio", not "link in our bio", and I was flagging the reviewer's scores, which describe the draft before the rewrite. I fixed both and added regression tests. After the fix, the only post still flagged was one that really was too short (81 words, minimum 90).
5. **No image quota on the free tier.** Every image call returned 429 with `limit: 0`: the Gemini free tier gives no quota to image models, so switching image models did not help. I added a fallback: READY posts without an AI image are published with a 1080x1350 JPEG text card (hook on a warm background), previewed in the review email. The SVG placeholder is never posted (Instagram does not accept SVG).
6. **n8n node set-up.** The Upload-Post node needed a Resource field that my first export did not have; its Photos field had to become `{{ $json.photo }}` so it can send either the AI image (binary) or the card URL; the Google Sheets append node reset to manual mapping, which I switched back to automatic because the item fields match the sheet headers exactly; and I added an idempotency key (week + post number) so a retry can never post the same image twice.

---

## Limitations and what I would do next

- **Thin facts.** Google News RSS only gives the headline (the snippet is usually the headline again), so captions lean on the practical takeaway rather than details. Next: fetch the article text and pass 2-3 key paragraphs to the copywriter, with the same grounding check.
- **Per-post approval and write-back.** Today one click approves all READY posts of the week. Next: approve per post and write the Instagram post URL and publish time back into the content calendar row.
- **Learning loop.** Pull likes/comments/saves per post after 7 days into the sheet and give the editor prompt the best-performing pillars and hooks as examples.
- **Brand templates.** Replace the plain text card with a template API (e.g. Canva/Bannerbear) so the headline uses Rumah123 fonts and colours, and enable billing for the AI image model.
- **Evaluation set.** Keep 20 past headlines with editor-approved captions and re-run them whenever a prompt changes, to catch regressions.

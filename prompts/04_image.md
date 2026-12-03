# Prompt 4 — Feed image

**Used in node:** `Guardrail checks` (builds the request) → `Gemini: generate image` (HTTP Request using the same n8n credential *Google Gemini(PaLM) Api* as the chat model nodes; the Chat Model node only returns text, and the HTTP call lets me set the 4:5 aspect ratio)
**Model:** `IMAGE_MODEL` from Config (Gemini image model, "Nano Banana" family), `responseModalities: ["TEXT","IMAGE"]`, `imageConfig.aspectRatio: "4:5"` (Instagram portrait feed size).
**Scene:** `{{SCENE}}` is the `image_prompt` written by the copywriter for that post.

Design choice: the image has **no text in it**. Image models still misspell words, and Rumah123's real posts use brand fonts and templates, so the headline is left for a designer (or a template tool such as Canva/Bannerbear in a later version) to add in the empty top third. If the image model fails or the free-tier quota runs out, the workflow does not stop: it attaches a simple placeholder card with the hook so the post can still be reviewed.

## Prompt template

```text
Create a photo-realistic, warm and optimistic image for an Instagram feed post (4:5 portrait) by an Indonesian property platform.
Scene: {{SCENE}}
Style: natural daylight, clean modern composition, authentic Indonesian setting (for example Jabodetabek housing, apartments, neighbourhoods), soft colours, editorial quality.
Leave calm empty space in the top third for a headline that a designer will add later.
Strict rules: no text, letters, numbers, signs, logos, watermarks or brand names anywhere in the image; no recognisable real people or public figures; no identifiable real buildings or developments.
```

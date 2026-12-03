"""Assemble the n8n workflow JSON from the readable source files in this repo.

Code node source lives in workflow/code-nodes/*.js and prompts live in prompts/*.md, so a reviewer
can read them as normal files. This script injects them into the n8n export format:

    python workflow/build_workflow.py   ->   workflow/rumah123_weekly_ig_generator.json
"""
import json
import re
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CODE = ROOT / "workflow" / "code-nodes"
PROMPTS = ROOT / "prompts"
OUT = ROOT / "workflow" / "rumah123_weekly_ig_generator.json"

NS = uuid.UUID("6f1d3a52-8b0e-4c55-9a77-0d5e6c1f2a99")  # stable ids between builds


def node_id(name):
    return str(uuid.uuid5(NS, name))


def text_blocks(md_file):
    return re.findall(r"```text\n(.*?)\n```", (PROMPTS / md_file).read_text(encoding="utf-8"), re.S)


editor = text_blocks("01_story_editor.md")
copy = text_blocks("02_copywriter.md")
review = text_blocks("03_brand_reviewer.md")
image = text_blocks("04_image.md")
PROMPT_TOKENS = {"__PROMPT_image__": image[0]}  # image prompt is filled in a Code node


def to_expression(prompt):
    """{{VAR}} placeholders -> n8n expressions reading the values a Code node prepared in $json.vars."""
    bare = re.sub(r"\{\{\w+\}\}", "", prompt)
    assert "{" not in bare and "}" not in bare, "stray curly brace in prompt (breaks LangChain templates)"
    return "=" + re.sub(r"\{\{(\w+)\}\}", r"{{ $json.vars.\1 }}", prompt)
HELPERS = (CODE / "_helpers.js").read_text(encoding="utf-8")


def js(file_name):
    src = (CODE / file_name).read_text(encoding="utf-8")
    src = src.replace("//__HELPERS__", HELPERS.rstrip())
    for token, value in PROMPT_TOKENS.items():
        src = src.replace(token, json.dumps(value, ensure_ascii=False))
    assert "__PROMPT_" not in src, f"unfilled prompt token in {file_name}"
    return src


nodes = []
connections = {}


def add(name, ntype, version, params, pos, **extra):
    node = {"parameters": params, "id": node_id(name), "name": name, "type": ntype,
            "typeVersion": version, "position": pos}
    node.update(extra)
    nodes.append(node)
    return name


def code(name, file_name, pos, **extra):
    return add(name, "n8n-nodes-base.code", 2, {"jsCode": js(file_name)}, pos, **extra)


def connect(src, dst, src_output=0):
    outs = connections.setdefault(src, {}).setdefault("main", [])
    while len(outs) <= src_output:
        outs.append([])
    outs[src_output].append({"node": dst, "type": "main", "index": 0})


def llm_chain(name, prompts, temperature, pos):
    """Basic LLM Chain (root) + Google Gemini Chat Model (sub-node) pair."""
    system, user = prompts
    add(name, "@n8n/n8n-nodes-langchain.chainLlm", 1.7, {
        "promptType": "define",
        "text": to_expression(user),
        "messages": {"messageValues": [{"message": to_expression(system)}]},
        "batching": {"batchSize": 1, "delayBetweenBatches": 4000},
    }, pos, retryOnFail=True, maxTries=3, waitBetweenTries=5000)
    model = "Gemini model · " + {"Gemini: pick stories": "editor", "Gemini: write caption": "copywriter",
                                 "Gemini: review & rewrite": "reviewer"}[name]
    add(model, "@n8n/n8n-nodes-langchain.lmChatGoogleGemini", 1, {
        "modelName": "={{ 'models/' + $('Config').first().json.TEXT_MODEL }}",
        "options": {"temperature": temperature},
    }, [pos[0] + 20, pos[1] + 200])
    connections.setdefault(model, {})["ai_languageModel"] = [[{"node": name, "type": "ai_languageModel", "index": 0}]]
    return name


def if_node(name, conditions, pos):
    conds = []
    for i, (left, op_type, operation, right) in enumerate(conditions):
        c = {"id": node_id(f"{name}-{i}"), "leftValue": left, "rightValue": right,
             "operator": {"type": op_type, "operation": operation}}
        if right == "":
            c["operator"]["singleValue"] = True
        conds.append(c)
    return add(name, "n8n-nodes-base.if", 2, {
        "conditions": {"options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose"},
                       "conditions": conds, "combinator": "and"},
        "options": {},
    }, pos)


CFG = "$('Config').first().json"

Y = 320
# ---- triggers & config ----
add("Every Monday 08:00 WIB", "n8n-nodes-base.scheduleTrigger", 1.2,
    {"rule": {"interval": [{"field": "cronExpression", "expression": "0 8 * * 1"}]}}, [0, Y - 100])
add("Manual test run", "n8n-nodes-base.manualTrigger", 1, {}, [0, Y + 100])
code("Config", "00_config.js", [240, Y])
connect("Every Monday 08:00 WIB", "Config")
connect("Manual test run", "Config")

# ---- memory of past posts ----
add("Read past posts", "n8n-nodes-base.googleSheets", 4.5, {
    "documentId": {"__rl": True, "value": "", "mode": "list", "cachedResultName": "Rumah123 IG content calendar"},
    "sheetName": {"__rl": True, "value": "gid=0", "mode": "list", "cachedResultName": "Drafts"},
    "options": {},
}, [480, Y], alwaysOutputData=True, onError="continueRegularOutput")
connect("Config", "Read past posts")

# ---- news ingestion ----
code("Build feed list", "01_build_feed_list.js", [720, Y])
connect("Read past posts", "Build feed list")
add("Fetch Google News RSS", "n8n-nodes-base.httpRequest", 4.2, {
    "url": "={{ $json.url }}",
    "sendHeaders": True,
    "headerParameters": {"parameters": [{"name": "User-Agent", "value": "Mozilla/5.0 (n8n weekly IG generator)"}]},
    "options": {"response": {"response": {"responseFormat": "text", "outputPropertyName": "data"}}, "timeout": 30000},
}, [960, Y], retryOnFail=True, maxTries=2, waitBetweenTries=3000, onError="continueRegularOutput")
connect("Build feed list", "Fetch Google News RSS")
code("Parse, clean & dedupe news", "02_parse_news.js", [1200, Y])
connect("Fetch Google News RSS", "Parse, clean & dedupe news")

# ---- AI step 1: editor ----
code("Build editor request", "03_build_editor_request.js", [1440, Y])
connect("Parse, clean & dedupe news", "Build editor request")
llm_chain("Gemini: pick stories", editor, 0.2, [1680, Y])
connect("Build editor request", "Gemini: pick stories")
code("Parse picks", "04_parse_picks.js", [1920, Y])
connect("Gemini: pick stories", "Parse picks")

# ---- AI step 2: copywriter ----
Y2 = Y + 420
code("Build copywriter request", "05_build_copy_request.js", [240, Y2])
connect("Parse picks", "Build copywriter request")
llm_chain("Gemini: write caption", copy, 0.8, [480, Y2])
connect("Build copywriter request", "Gemini: write caption")

# ---- AI step 3: reviewer ----
code("Build reviewer request", "06_build_review_request.js", [720, Y2])
connect("Gemini: write caption", "Build reviewer request")
llm_chain("Gemini: review & rewrite", review, 0.3, [960, Y2])
connect("Build reviewer request", "Gemini: review & rewrite")
code("Guardrail checks", "07_guardrails.js", [1200, Y2])
connect("Gemini: review & rewrite", "Guardrail checks")

# ---- AI step 4: image (optional) ----
if_node("Generate images?", [(f"={{{{ {CFG}.GENERATE_IMAGES }}}}", "boolean", "true", "")], [1440, Y2])
connect("Guardrail checks", "Generate images?")
add("Gemini: generate image", "n8n-nodes-base.httpRequest", 4.2, {
    "method": "POST",
    "url": "=https://generativelanguage.googleapis.com/v1beta/models/{{ " + CFG + ".IMAGE_MODEL }}:generateContent",
    "authentication": "predefinedCredentialType",
    "nodeCredentialType": "googlePalmApi",
    "sendBody": True,
    "specifyBody": "json",
    "jsonBody": "={{ JSON.stringify($json.image_body) }}",
    "options": {"batching": {"batch": {"batchSize": 1, "batchInterval": 6000}}, "timeout": 180000},
}, [1680, Y2 - 120], retryOnFail=True, maxTries=2, waitBetweenTries=5000, onError="continueRegularOutput")
connect("Generate images?", "Gemini: generate image", 0)
code("Attach image or placeholder", "08_attach_image.js", [1920, Y2])
connect("Gemini: generate image", "Attach image or placeholder")
connect("Generate images?", "Attach image or placeholder", 1)

# ---- outputs: content calendar + review email ----
Y3 = Y2 + 300
add("Append to content calendar", "n8n-nodes-base.googleSheets", 4.5, {
    "operation": "append",
    "documentId": {"__rl": True, "value": "", "mode": "list", "cachedResultName": "Rumah123 IG content calendar"},
    "sheetName": {"__rl": True, "value": "gid=0", "mode": "list", "cachedResultName": "Drafts"},
    "columns": {"mappingMode": "autoMapInputData", "value": {}, "matchingColumns": [], "schema": []},
    "options": {},
}, [2160, Y2 - 100])
connect("Attach image or placeholder", "Append to content calendar")
code("Build email digest", "09_build_digest.js", [2160, Y2 + 100])
connect("Attach image or placeholder", "Build email digest")
add("Email digest to reviewer", "n8n-nodes-base.gmail", 2.1, {
    "sendTo": "={{ $('Config').first().json.REVIEWER_EMAIL }}",
    "subject": "={{ $json.subject }}",
    "emailType": "html",
    "message": "={{ $json.html }}",
    "options": {
        "appendAttribution": False,
        "attachmentsUi": {"attachmentsBinary": [{"property": "={{ $json.attachment_names }}"}]},
    },
}, [2400, Y2 + 100], webhookId=node_id("gmail-webhook"))
connect("Build email digest", "Email digest to reviewer")

# ---- publish to Instagram, only after human approval ----
if_node("Publish step on?", [
    (f"={{{{ {CFG}.PUBLISH_TO_INSTAGRAM }}}}", "boolean", "true", ""),
    ("={{ $('Build email digest').first().json.publishable_count }}", "number", "gt", 0),
], [2640, Y2 + 100])
connect("Email digest to reviewer", "Publish step on?")
add("Ask approval to publish", "n8n-nodes-base.gmail", 2.1, {
    "operation": "sendAndWait",
    "sendTo": f"={{{{ {CFG}.REVIEWER_EMAIL }}}}",
    "subject": f"=[Approve?] Publish {{{{ $('Build email digest').first().json.publishable_count }}}} Rumah123 IG post(s) · week of {{{{ {CFG}.RUN_DATE }}}}",
    "message": "={{ $('Build email digest').first().json.approval_message }}",
    "approvalOptions": {"values": {"approvalType": "double", "approveLabel": "Publish to Instagram",
                                   "disapproveLabel": "Do not publish"}},
    "options": {"limitWaitTime": {"values": {"limitType": "afterTimeInterval",
                                             "resumeAmount": f"={{{{ {CFG}.APPROVAL_WAIT_HOURS }}}}",
                                             "resumeUnit": "hours"}}},
}, [2880, Y2 + 100], webhookId=node_id("gmail-approval-webhook"))
connect("Publish step on?", "Ask approval to publish", 0)
if_node("Approved?", [("={{ !!($json.data && $json.data.approved) }}", "boolean", "true", "")], [3120, Y2 + 100])
connect("Ask approval to publish", "Approved?")
code("Prepare approved posts", "10_prepare_publish.js", [3360, Y2 + 100])
connect("Approved?", "Prepare approved posts", 0)
add("Upload to Instagram (Upload-Post)", "n8n-nodes-upload-post.uploadPost", 1, {
    "operation": "uploadPhotos",
    "user": f"={{{{ {CFG}.UPLOAD_POST_USER }}}}",
    "platform": ["instagram"],
    "title": "={{ $json.caption }}",
    "photos": "image",
}, [3600, Y2], retryOnFail=True, maxTries=2, waitBetweenTries=10000)
connect("Prepare approved posts", "Upload to Instagram (Upload-Post)")
add("Upload-Post API (backup, disabled)", "n8n-nodes-base.httpRequest", 4.2, {
    "method": "POST",
    "url": "https://api.upload-post.com/api/upload_photos",
    "authentication": "genericCredentialType",
    "genericAuthType": "httpHeaderAuth",
    "sendBody": True,
    "contentType": "multipart-form-data",
    "bodyParameters": {"parameters": [
        {"parameterType": "formBinaryData", "name": "photos[]", "inputDataFieldName": "image"},
        {"name": "user", "value": f"={{{{ {CFG}.UPLOAD_POST_USER }}}}"},
        {"name": "platform[]", "value": "instagram"},
        {"name": "title", "value": "={{ $json.caption }}"},
    ]},
    "options": {"timeout": 120000},
}, [3600, Y2 + 220], disabled=True)
connect("Prepare approved posts", "Upload-Post API (backup, disabled)")

# ---- sticky notes (documentation on the canvas) ----
STICKIES = [
    ("Note: overview", [-40, -40], 880, 220, 4,
     "## Rumah123 · Weekly IG post generator\n"
     "Every Monday 08:00 WIB: read this week's Indonesian property news → AI editor picks 3 stories "
     "(different content pillars) → AI copywriter writes captions → AI reviewer scores & rewrites → "
     "code guardrails → AI image → **content calendar (Google Sheets) + review email** → "
     "**approval email** → only if approved: **Instagram via Upload-Post**.\n\n"
     "Edit settings only in **Config**. All Gemini nodes use one credential: *Google Gemini(PaLM) Api*."),
    ("Note: ingestion", [700, Y + 160], 720, 160, 7,
     "### 1 · News ingestion (no AI)\nGoogle News RSS (ID edition) → parse XML in code → drop old, "
     "brand-unsafe, competitor, already-posted and near-duplicate headlines. Saves tokens and avoids "
     "re-posting the same story."),
    ("Note: prompt chain", [200, Y2 + 160], 1240, 180, 5,
     "### 2 · Prompt chain (Basic LLM Chain + Gemini Chat Model)\nEditor → Copywriter → Reviewer, JSON output parsed in code. "
     "Same brand voice & rubric as my Section 1 prompts, plus grounding rules: only facts from the "
     "headline/snippet, credit the publisher. Then **Guardrail checks** re-verifies word count, hook "
     "length, emojis, hashtags, banned phrases, competitors and *numbers not in the source*."),
    ("Note: outputs", [2120, Y2 + 280], 520, 200, 6,
     "### 3 · Human-in-the-loop output\nSheet row per draft (status READY FOR REVIEW / NEEDS FIX) + one "
     "digest email with images attached. Image fails or quota runs out → placeholder card, run still "
     "finishes."),
    ("Note: publish", [2600, Y2 + 280], 1240, 200, 3,
     "### 4 · Publish to Instagram (after approval only)\nGmail *send and wait*: the reviewer clicks "
     "**Publish to Instagram** or **Do not publish** (no answer in APPROVAL_WAIT_HOURS = nothing is "
     "posted). Only READY posts with a real AI image are uploaded, via the verified **Upload-Post** node. "
     "The disabled HTTP node is a backup that calls the same Upload-Post API directly."),
]
for name, pos, width, height, color, content in STICKIES:
    add(name, "n8n-nodes-base.stickyNote", 1,
        {"content": content, "height": height, "width": width, "color": color}, pos)

workflow = {
    "name": "Rumah123 · Weekly IG Post Generator (property news → drafts)",
    "nodes": nodes,
    "connections": connections,
    "active": False,
    "settings": {"executionOrder": "v1", "timezone": "Asia/Jakarta", "saveManualExecutions": True},
    "pinData": {},
    "meta": {"templateCredsSetupCompleted": False},
    "tags": [],
}

if __name__ == "__main__":
    OUT.write_text(json.dumps(workflow, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    names = {n["name"] for n in nodes}
    for src, conn in connections.items():
        assert src in names, src
        for branches in conn.values():
            for branch in branches:
                for c in branch:
                    assert c["node"] in names, c["node"]
    print(f"wrote {OUT.relative_to(ROOT)}: {len(nodes)} nodes, {len(connections)} connected sources")

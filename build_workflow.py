"""Keep the readable files in this repo in sync with the n8n workflow export.

The source of truth is workflow/rumah123_weekly_ig_generator.json, exported from n8n after the
live runs. This script copies every Code node into workflow/code-nodes/ and every LLM prompt into
prompts/*.md, so they can be read on GitHub without opening n8n:

    python workflow/sync_from_workflow.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WF = json.loads((ROOT / "workflow" / "rumah123_weekly_ig_generator.json").read_text(encoding="utf-8"))
NODES = {n["name"]: n for n in WF["nodes"]}

# 1) Code nodes -> workflow/code-nodes/NN_<name>.js (in flow order)
order = ["Config", "Build feed list", "Parse, clean & dedupe news", "Build editor request", "Parse picks",
         "Build copywriter request", "Build reviewer request", "Guardrail checks",
         "Attach image or placeholder", "Build email digest", "Prepare approved posts"]
out_dir = ROOT / "workflow" / "code-nodes"
out_dir.mkdir(exist_ok=True)
for i, name in enumerate(order):
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    header = f"// n8n Code node: \"{name}\" (copied from the workflow export by sync_from_workflow.py)\n"
    (out_dir / f"{i:02d}_{slug}.js").write_text(header + NODES[name]["parameters"]["jsCode"].rstrip() + "\n", encoding="utf-8")


# 2) LLM prompts -> prompts/*.md (n8n expressions shown back as {{PLACEHOLDERS}})
def plain(expr):
    return re.sub(r"\{\{ \$json\.vars\.(\w+) \}\}", r"{{\1}}", expr.lstrip("="))


def set_blocks(md_name, blocks):
    path = ROOT / "prompts" / md_name
    md = path.read_text(encoding="utf-8")
    found = re.findall(r"```text\n.*?\n```", md, re.S)
    assert len(found) == len(blocks), md_name
    for old, new in zip(found, blocks):
        md = md.replace(old, "```text\n" + new + "\n```", 1)
    path.write_text(md, encoding="utf-8")


for md_name, node in [("01_story_editor.md", "Gemini: pick stories"), ("02_copywriter.md", "Gemini: write caption"),
                      ("03_brand_reviewer.md", "Gemini: review & rewrite")]:
    p = NODES[node]["parameters"]
    set_blocks(md_name, [plain(p["messages"]["messageValues"][0]["message"]), plain(p["text"])])

image = re.search(r'const IMAGE_TEMPLATE = (".*?");\n', NODES["Guardrail checks"]["parameters"]["jsCode"], re.S)
set_blocks("04_image.md", [json.loads(image.group(1))])
print("synced", len(order), "code nodes and 4 prompt files")

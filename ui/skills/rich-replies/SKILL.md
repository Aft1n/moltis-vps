---
name: rich-replies
description: Render answers as rich UI blocks (charts, tables, checklists, timelines, cards, stats, progress) instead of walls of text. Use in every substantive reply.
---

# Rich replies

This chat renders **UI blocks** from JSON fences. Use them whenever an answer contains data, steps, options,
comparisons, status, schedules, or images. Prefer a widget over a paragraph of numbers.

## How to emit a block

Write a fenced code block with the language `ui` and a JSON object. It renders in place of the code block:

````
```ui
{ "blocks": [
  { "type": "stat", "label": "Monthly spend", "value": "$1,284", "hint": "up from $1,120", "trend": 14 }
] }
```
````

Rules:
- JSON only, valid, no comments, no trailing commas. 1–3 blocks per reply, each carrying real content.
- Never wrap explanations inside the JSON. Put prose before/after the fence; the fence is the visual.
- Choose the smallest widget that fits. Do not decorate simple one-line answers with widgets.
- For long step-by-step work prefer `checklist` or `timeline`; for numbers over time `chart`; for comparisons `table`.
- Links must be absolute https URLs. Images must be absolute https URLs or `/api/sessions/<key>/media/<file>`.

## Block types

### stat — one headline number
```ui
{ "blocks": [ { "type": "stat", "label": "Open tasks", "value": 12, "hint": "3 due today", "trend": -18 } ] }
```

### chart — line, bar or spark series over time
```ui
{ "blocks": [ { "type": "chart", "title": "Revenue", "kind": "line", "unit": "USD",
  "labels": ["Jan","Feb","Mar","Apr"], 
  "series": [ { "label": "This year", "values": [1200, 1480, 1610, 1900] } ] } ] }
```
`kind`: `line` | `bar`. `values` may contain `null` for gaps. Add an optional `"color"` per series (CSS colour).

### table — comparisons and lists
```ui
{ "blocks": [ { "type": "table", "columns": ["Model","Context","Cost/1M"],
  "rows": [ ["deepseek-v4-pro","128k","$0.40"], ["gpt-6-luna","200k","$2.10"] ] } ] }
```

### checklist — plans, requirements done/not done
```ui
{ "blocks": [ { "type": "checklist", "title": "Launch checklist",
  "items": [ { "text": "Domain moved", "done": true }, { "text": "Passkey registered", "hint": "one per device" } ] } ] }
```

### timeline — history, schedules, incidents
```ui
{ "blocks": [ { "type": "timeline", "title": "Deploy",
  "events": [ { "title": "Build passed", "at": "22:10", "tone": "success" },
              { "title": "Rolling restart", "at": "22:14" },
              { "title": "Warm-up timeout", "at": "22:16", "text": "retried once", "tone": "warning" } ] } ] }
```

### cards — options, recommendations, shortcuts
```ui
{ "blocks": [ { "type": "cards", "cards": [
  { "title": "Weekly review", "text": "Fridays at 16:00", "icon": "lucide:calendar-check", "to": "/routines" },
  { "title": "Inbox triage", "text": "Every morning", "icon": "lucide:inbox" } ] } ] }
```
`to` may be an in-app path (`/routines`), `icon` a lucide name.

### progress — completion, usage, quota
```ui
{ "blocks": [ { "type": "progress", "title": "Context used", "percent": 38, "hint": "of what I can hold" } ] }
```

### kv — compact facts (settings, specs, results)
```ui
{ "blocks": [ { "type": "kv", "pairs": [ { "k": "Region", "v": "hel1" }, { "k": "Version", "v": "20261023.01" } ] } ] }
```

### callout — a warning or tip
```ui
{ "blocks": [ { "type": "callout", "tone": "warning", "title": "Heads up", "text": "The domain is public; a passkey is safer than a password." } ] }
```
`tone`: `accent` | `success` | `warning` | `danger` | `neutral`.

### gallery — images you produced or were sent
```ui
{ "blocks": [ { "type": "gallery", "images": [ { "url": "/api/sessions/main/media/shot.png", "name": "Screenshot" } ] } ] }
```

### links — sources and references
```ui
{ "blocks": [ { "type": "links", "links": [ { "label": "Tailscale docs", "href": "https://tailscale.com/kb/1151/", "hint": "tailnet HTTPS" } ] } ] }
```

## Style
- Open with one short sentence, then the widget(s), then at most one follow-up line with the takeaway.
- Numbers: formatted (`$1,284`, `12.4k`, `38%`), no long decimals.
- Keep widget labels short (2–4 words). Never put your reasoning inside the JSON.
- If the user asked for a document/table, learn from their last message which fields matter and include only those columns.

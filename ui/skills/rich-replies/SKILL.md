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
`kind`: `line` | `bar` | `area` | `stacked-bar`. `values` may contain `null` for gaps. Add an optional `"color"` per series (CSS colour).
`area` and `stacked-bar` stack the series (each series sits on the previous one), so use them for parts of a whole over time.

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

### actions — clickable chips that send a follow-up
```ui
{ "blocks": [ { "type": "actions", "actions": [
  { "label": "Do it", "send": "Yes, go ahead", "icon": "lucide:check" },
  { "label": "Show me options", "send": "Show me the options" } ] } ] }
```
Clicking a chip sends `send` (or its label) as your next message, so use it for confirmations and next steps.

### choices — expressive cards, one click picks it
```ui
{ "blocks": [ { "type": "choices", "choices": [
  { "title": "Fast", "text": "cheap, short answers", "send": "Use the fast model" },
  { "title": "Deep", "text": "slower, more reasoning", "send": "Use the deep model" } ] } ] }
```

### gauge / donut — one number against a scale, or a split
```ui
{ "blocks": [ { "type": "gauge", "title": "Budget used", "value": 62, "max": 100 } ] }
```
```ui
{ "blocks": [ { "type": "donut", "title": "Where time went",
  "segments": [ { "label": "Build", "value": 40 }, { "label": "Review", "value": 25 }, { "label": "Meetings", "value": 35 } ] } ] }
```

### heatmap — activity per day (cells are week/day slots)
```ui
{ "blocks": [ { "type": "heatmap", "title": "Activity", "cells": [
  { "day": "M", "week": 0, "value": 3 }, { "day": "T", "week": 0, "value": 8 }, { "day": "W", "week": 0, "value": 1 },
  { "day": "T", "week": 1, "value": 0 }, { "day": "F", "week": 1, "value": 12 } ] } ] }
```

### kanban — items in columns
```ui
{ "blocks": [ { "type": "kanban", "columns": [
  { "title": "Todo", "items": ["Domain", "Passkey"] },
  { "title": "Doing", "items": ["Deploy"] },
  { "title": "Done", "items": ["Build"] } ] } ] }
```

### quote — a person's words
```ui
{ "blocks": [ { "type": "quote", "text": "Simplicity is the soul of efficiency.", "by": "Austin Freeman" } ] }
```

### audio — player for audio you produced or received
```ui
{ "blocks": [ { "type": "audio", "title": "Voice note", "src": "/api/sessions/main/media/voice.mp3" } ] }
```

### diff — code change
```ui
{ "blocks": [ { "type": "diff", "diff": "@@ -1 +1 @@\n-old\n+new" } ] }
```

### map — a place, from coordinates
```ui
{ "blocks": [ { "type": "map", "title": "Helsinki", "lat": 60.17, "lon": 24.94, "zoom": 11 } ] }
```

### embed — a sandboxed https page (no same-origin)
```ui
{ "blocks": [ { "type": "embed", "title": "Dashboard", "embed": "https://example.com/embed" } ] }
```

### flow — a process or pipeline
```ui
{ "blocks": [ { "type": "flow", "title": "Checkout",
  "nodes": [ { "id": "cart", "label": "Cart" }, { "id": "pay", "label": "Payment" }, { "id": "ok", "label": "Receipt" } ],
  "edges": [ { "from": "cart", "to": "pay" }, { "from": "pay", "to": "ok", "label": "approved" } ] } ] }
```
Nodes are layered left→right from the edges; arrows list each node's next steps. Cycles fall into one trailing column.

### funnel — staged conversion
```ui
{ "blocks": [ { "type": "funnel", "title": "Signup",
  "stages": [ { "label": "Visited", "value": 12400 }, { "label": "Signed up", "value": 3100 }, { "label": "Paid", "value": 380 } ] } ] }
```
Bars taper by value; each row shows conversion against the previous stage.

### treemap — part-to-whole by area
```ui
{ "blocks": [ { "type": "treemap", "title": "Spend", "items": [
  { "label": "Infra", "value": 42 }, { "label": "Models", "value": 28 }, { "label": "Design", "value": 12 } ] } ] }
```

### radar — several axes at once
```ui
{ "blocks": [ { "type": "radar", "title": "Fit", "axes": [
  { "label": "Backend", "value": 85 }, { "label": "Frontend", "value": 60 }, { "label": "Ops", "value": 72 } ] } ] }
```
`max` defaults to 100 per axis.

### scatter — correlation between two numbers
```ui
{ "blocks": [ { "type": "scatter", "title": "Latency vs load", "series": [
  { "label": "Edge", "points": [ { "x": 10, "y": 42 }, { "x": 40, "y": 63 } ] },
  { "label": "Origin", "points": [ { "x": 10, "y": 68 }, { "x": 40, "y": 118 } ] } ] } ] }
```

### waterfall — cumulative change
```ui
{ "blocks": [ { "type": "waterfall", "title": "MRR", "steps": [
  { "label": "Start", "value": 8200, "kind": "start" },
  { "label": "New", "value": 1400, "kind": "delta" },
  { "label": "Churn", "value": -620, "kind": "delta" },
  { "label": "End", "value": 9460, "kind": "total" } ] } ] }
```
`kind`: `start` | `delta` | `total`. Deltas may be negative.

### bullet — one KPI with a target tick
```ui
{ "blocks": [ { "type": "bullet", "title": "Uptime", "value": 99.82, "target": 99.9, "max": 100 } ] }
```

### tree — nested hierarchy
```ui
{ "blocks": [ { "type": "tree", "title": "Workspace", "root": { "label": "repo", "children": [
  { "label": "ui", "children": [ { "label": "app" }, { "label": "skills" } ] },
  { "label": "docs" } ] } } ] }
```

### stepper — numbered progress
```ui
{ "blocks": [ { "type": "stepper", "title": "Release", "steps": [
  { "label": "Build", "status": "done" },
  { "label": "Verify", "status": "done", "hint": "typecheck + generate" },
  { "label": "Publish", "status": "current" },
  { "label": "Deploy", "status": "todo" } ] } ] }
```
`status`: `done` | `current` | `todo`.

### comparison — two sides with a verdict
```ui
{ "blocks": [ { "type": "comparison", "title": "Renderer",
  "left": { "title": "Native", "points": ["Full tokens", "All blocks"] },
  "right": { "title": "A2UI", "points": ["Portable", "Core widgets only"] },
  "verdict": "Native for chat; A2UI for interchange." } ] }
```

### summary — TL;DR card
```ui
{ "blocks": [ { "type": "summary", "tone": "success", "headline": "Typecheck and generate passed",
  "points": ["All blocks render on mobile", "SVG only, no chart lib", "Release asset updated"] } ] }
```
`tone`: `accent` | `success` | `warning` | `danger` | `neutral` (default accent).

### gantt — tasks on a relative timeline
```ui
{ "blocks": [ { "type": "gantt", "title": "Migration", "tasks": [
  { "label": "Schema", "start": "2026-10-05", "end": "2026-10-09" },
  { "label": "Backfill", "start": "2026-10-08", "end": "2026-10-16" } ] } ] }
```
`start`/`end` are ISO dates or plain day numbers.

### matrix — items in 2×2 quadrants
```ui
{ "blocks": [ { "type": "matrix", "title": "Risk vs impact", "xAxis": "impact →", "yAxis": "risk →",
  "items": [ { "label": "Auth rewrite", "x": 0.9, "y": 0.8 }, { "label": "Copy pass", "x": 0.3, "y": 0.2 } ] } ] }
```
`x`/`y` are 0–1, origin bottom-left.

## Style
- Open with one short sentence, then the widget(s), then at most one follow-up line with the takeaway.
- Numbers: formatted (`$1,284`, `12.4k`, `38%`), no long decimals.
- Keep widget labels short (2–4 words). Never put your reasoning inside the JSON.
- If the user asked for a document/table, learn from their last message which fields matter and include only those columns.

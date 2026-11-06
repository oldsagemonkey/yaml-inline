# YAML Inline

YAML Inline displays values from a note's YAML frontmatter in the body of that same note. Write `{{yaml:property}}` where you want a value to appear. The value is shown in Reading view and Live Preview, while the token stays in your Markdown file.

## Install

1. Create a folder named `yaml-inline` inside your vault's `.obsidian/plugins/` folder.
2. Copy `manifest.json`, `main.js`, and `styles.css` into that folder.
3. In Obsidian, open **Settings → Community plugins**, enable community plugins if needed, and turn on **YAML Inline**. If it does not appear, reload Obsidian.

## Use

Add properties to the top of a note, then refer to them in the note body:

```markdown
---
project: Garden redesign
status: In progress
complete: false
owner:
  name: Sam
tags:
  - home
  - planning
---

# {{yaml:project}}

Status: {{yaml:status}}
Owner: {{yaml:owner.name}}
Tags: {{yaml:tags}}
Complete: {{yaml:complete}}
```

The example displays **Garden redesign**, **In progress**, **Sam**, and **home, planning**. `complete` appears as a read-only checkbox. Dot-separated paths such as `owner.name` access nested properties. Paths refer to the current note only.

Changes to a property's value update its displayed occurrences. To edit a token in Live Preview, place the cursor on it to reveal its Markdown source.

## Display rules

| Property value | Display |
| --- | --- |
| Missing property | `—` |
| Empty or `null` value | Blank |
| List | Items separated by commas |
| Date | `YYYY-MM-DD` |
| Object | JSON text |
| Top-level boolean | Read-only checkbox when its Obsidian property type is Checkbox or has no assigned type; otherwise `true` or `false` |

Tokens inside inline code and fenced code blocks remain literal. The plugin has no settings or commands.

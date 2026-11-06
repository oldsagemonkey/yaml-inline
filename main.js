const { Plugin, MarkdownRenderChild, editorLivePreviewField, getFrontMatterInfo, parseYaml } = require("obsidian");
const { ViewPlugin, Decoration, WidgetType } = require("@codemirror/view");

const TOKEN = /\{\{yaml:([^{}\n]+?)\}\}/g;

function getValue(frontmatter, path) {
  if (!frontmatter || typeof frontmatter !== "object") return undefined;
  const parts = path.trim().split(".").map((part) => part.trim());
  if (parts.some((part) => !part)) return undefined;

  let value = frontmatter;
  for (const part of parts) {
    if (value === null || typeof value !== "object" || !Object.prototype.hasOwnProperty.call(value, part)) {
      return undefined;
    }
    value = value[part];
  }
  return value;
}

function formatValue(value) {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.map(formatValue).join(", ");
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function displayValue(frontmatter, path) {
  const value = getValue(frontmatter, path);
  return value === undefined ? "—" : formatValue(value);
}

function renderedValue(frontmatter, path, types = {}) {
  const value = getValue(frontmatter, path);
  const propertyType = types[path.toLowerCase()];
  if (!path.includes(".") && typeof value === "boolean" && (propertyType === "checkbox" || propertyType === undefined)) {
    return { kind: "checkbox", checked: value };
  }
  return { kind: "text", text: displayValue(frontmatter, path) };
}

function renderDisplay(span, display) {
  span.classList.toggle("is-checkbox", display.kind === "checkbox");
  if (display.kind === "checkbox") {
    const checkbox = span.ownerDocument.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = display.checked;
    checkbox.disabled = true;
    checkbox.setAttribute("aria-label", display.checked ? "Checked" : "Unchecked");
    span.replaceChildren(checkbox);
  } else {
    span.textContent = display.text;
  }
}

function readFrontmatter(source) {
  try {
    const info = getFrontMatterInfo(source);
    return info.exists ? (parseYaml(info.frontmatter) || {}) : {};
  } catch (error) {
    console.warn("YAML Inline: could not parse frontmatter", error);
    return {};
  }
}

function skippedElement(element) {
  return element.closest("code, pre, a, script, style, textarea, .yaml-inline-value") !== null;
}

function renderTextNodes(root, frontmatter, types) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement && !skippedElement(node.parentElement) && node.nodeValue.includes("{{yaml:")) {
      nodes.push(node);
    }
  }

  for (const node of nodes) {
    const source = node.nodeValue;
    const fragment = doc.createDocumentFragment();
    let offset = 0;
    TOKEN.lastIndex = 0;
    for (const match of source.matchAll(TOKEN)) {
      if (match.index > 0 && source[match.index - 1] === "\\") continue;
      fragment.append(doc.createTextNode(source.slice(offset, match.index)));
      const path = match[1].trim();
      const span = doc.createElement("span");
      span.className = "yaml-inline-value";
      span.dataset.yamlPath = path;
      span.title = match[0];
      renderDisplay(span, renderedValue(frontmatter, path, types));
      fragment.append(span);
      offset = match.index + match[0].length;
    }
    if (offset > 0) {
      fragment.append(doc.createTextNode(source.slice(offset)));
      node.replaceWith(fragment);
    }
  }
}

class InlineRenderChild extends MarkdownRenderChild {
  constructor(element, plugin, path) {
    super(element);
    this.plugin = plugin;
    this.path = path;
  }

  onload() {
    this.registerEvent(this.plugin.app.metadataCache.on("changed", (file) => {
      if (file.path !== this.path) return;
      const frontmatter = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter || {};
      this.containerEl.querySelectorAll(".yaml-inline-value").forEach((span) => {
        renderDisplay(span, renderedValue(frontmatter, span.dataset.yamlPath || "", this.plugin.propertyTypes));
      });
    }));
  }
}

class ValueWidget extends WidgetType {
  constructor(path, display) {
    super();
    this.path = path;
    this.display = display;
  }

  eq(other) {
    return other.path === this.path && other.display.kind === this.display.kind &&
      other.display.checked === this.display.checked && other.display.text === this.display.text;
  }

  toDOM(view) {
    const span = view.dom.ownerDocument.createElement("span");
    span.className = "yaml-inline-value";
    span.title = `{{yaml:${this.path}}}`;
    renderDisplay(span, this.display);
    return span;
  }
}

function excludedLines(doc) {
  const excluded = new Set();
  let fence = null;
  let yaml = false;
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number).text;
    if (number === 1 && line.trim() === "---") {
      yaml = true;
      excluded.add(number);
      continue;
    }
    if (yaml) {
      excluded.add(number);
      if (/^(---|\.\.\.)\s*$/.test(line)) yaml = false;
      continue;
    }
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (match) {
      const marker = match[1];
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      excluded.add(number);
      continue;
    }
    if (fence) excluded.add(number);
  }
  return excluded;
}

function insideInlineCode(line, offset) {
  let codeTicks = 0;
  for (let index = 0; index < offset;) {
    if (line[index] !== "`") { index++; continue; }
    let end = index + 1;
    while (line[end] === "`") end++;
    const ticks = end - index;
    if (codeTicks === 0) codeTicks = ticks;
    else if (codeTicks === ticks) codeTicks = 0;
    index = end;
  }
  return codeTicks !== 0;
}

function buildDecorations(view, types) {
  if (!view.state.field(editorLivePreviewField, false)) return Decoration.none;
  const doc = view.state.doc;
  const frontmatter = readFrontmatter(doc.toString());
  const excluded = excludedLines(doc);
  const ranges = [];

  for (const visible of view.visibleRanges) {
    const startLine = doc.lineAt(visible.from).number;
    const endLine = doc.lineAt(visible.to).number;
    for (let number = startLine; number <= endLine; number++) {
      if (excluded.has(number)) continue;
      const line = doc.line(number);
      TOKEN.lastIndex = 0;
      for (const match of line.text.matchAll(TOKEN)) {
        if (match.index > 0 && line.text[match.index - 1] === "\\") continue;
        if (insideInlineCode(line.text, match.index)) continue;
        const from = line.from + match.index;
        const to = from + match[0].length;
        if (from < visible.from || to > visible.to) continue;
        if (view.state.selection.ranges.some((selection) => selection.from <= to && selection.to >= from)) continue;
        const path = match[1].trim();
        ranges.push(Decoration.replace({ widget: new ValueWidget(path, renderedValue(frontmatter, path, types)) }).range(from, to));
      }
    }
  }
  return Decoration.set(ranges, true);
}

module.exports = class YamlInlinePlugin extends Plugin {
  async onload() {
    this.propertyTypes = {};
    try {
      const source = await this.app.vault.adapter.read(`${this.app.vault.configDir}/types.json`);
      this.propertyTypes = JSON.parse(source).types || {};
    } catch (error) {
      console.warn("YAML Inline: could not load property types", error);
    }

    this.registerMarkdownPostProcessor((element, context) => {
      const file = this.app.vault.getAbstractFileByPath(context.sourcePath);
      const frontmatter = file ? (this.app.metadataCache.getFileCache(file)?.frontmatter || context.frontmatter || {}) : (context.frontmatter || {});
      renderTextNodes(element, frontmatter, this.propertyTypes);
      if (element.querySelector(".yaml-inline-value")) {
        context.addChild(new InlineRenderChild(element, this, context.sourcePath));
      }
    });

    const plugin = this;
    this.registerEditorExtension(ViewPlugin.fromClass(class {
      constructor(view) { this.decorations = buildDecorations(view, plugin.propertyTypes); }
      update(update) {
        if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged) {
          this.decorations = buildDecorations(update.view, plugin.propertyTypes);
        }
      }
    }, { decorations: (plugin) => plugin.decorations }));
  }
};

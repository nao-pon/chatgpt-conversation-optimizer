(() => {
  "use strict";

  const root = typeof globalThis !== "undefined" ? globalThis : window;
  const expressions = root.CGORichExpressions;

  const SUPPORTED_TAGS = new Set([
    "card",
    "box",
    "row",
    "col",
    "text",
    "title",
    "badge",
    "icon",
    "divider",
    "radio-group",
    "radio",
    "label",
    "checkbox",
    "button",
    "underline",
    "popover",
    "popover-trigger",
    "popover-content",
    "appblock",
    "cgo-condition",
    "input",
    "textarea",
    "date-picker",
    "select",
    "segmented-control",
    "math",
    "chart",
    "spacer",
    "slider",
    "table",
    "table-row",
    "table-cell",
    "caption",
    "list",
    "list-item",
    "grid",
    "grid-item",
  ]);
  const VOID_TAGS = new Set(["icon", "divider", "spacer", "slider", "input", "textarea", "date-picker", "select", "segmented-control", "math", "chart"]);
  const INLINE_TEXT_PARENTS = new Set(["text", "title", "badge", "radio", "table-cell", "caption", "label", "checkbox", "button", "underline", "popover-trigger"]);
  const BLOCK_TAGS = [...SUPPORTED_TAGS].filter((tag) => (!VOID_TAGS.has(tag) || tag === "chart" || tag === "math") && !["label", "checkbox", "button", "popover", "popover-trigger", "popover-content", "cgo-condition"].includes(tag));
  const IDENTIFIER = String.raw`[a-zA-Z_$][\w$]*`;
  const QUOTED_STRING = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')`;
  const CHECKLIST_COUNT_SUFFIX = String.raw`\s*\.\s*filter\s*\(\s*Boolean\s*\)\s*\.\s*length`;
  const CHECKLIST_COUNT = IDENTIFIER + CHECKLIST_COUNT_SUFFIX;
  const CHECKLIST_COUNT_PATTERN = new RegExp(`^(${IDENTIFIER})${CHECKLIST_COUNT_SUFFIX}$`);
  const COLLECTION_LENGTH_PATTERN = new RegExp(String.raw`^(${IDENTIFIER})\s*\.\s*length$`);
  const CHECKLIST_ITEM_PATTERN = new RegExp(String.raw`^(${IDENTIFIER})\s*\[\s*(\d+)\s*\]$`);
  const CHECKLIST_PROGRESS_PATTERN = new RegExp(
    "^`\\$\\{\\s*" + String.raw`(${CHECKLIST_COUNT}|${IDENTIFIER})\s*/\s*(?:(${IDENTIFIER})\s*\.\s*length|(\d+))\s*\*\s*100\s*\}%` + "`$"
  );
  const CHECKLIST_ALIAS_PATTERN = new RegExp(String.raw`^const\s+(${IDENTIFIER})\s*=\s*(${CHECKLIST_COUNT})\s*;?$`);
  const CHECKLIST_GATE_PATTERN = new RegExp(String.raw`^!\s*(${IDENTIFIER})\s*\.\s*every\s*\(\s*Boolean\s*\)$`);
  const LITERAL_COPY_PATTERN = new RegExp(String.raw`^\(\s*\)\s*=>\s*GenUI\.copy\(\s*(${QUOTED_STRING})\s*\)$`);
  const CHECKLIST_RESET_PATTERN = new RegExp(String.raw`^\(\s*\)\s*=>\s*(${IDENTIFIER})\s*\(\s*(\[[^\]]*\])\s*\)$`);
  const CHECKLIST_COPY_PATTERN = new RegExp([
    String.raw`^\(\s*\)\s*=>\s*GenUI\s*\.\s*copy\s*\(\s*(?<heading>${QUOTED_STRING})\s*\+\s*`,
    String.raw`(?<collection>${IDENTIFIER})\s*\.\s*map\s*\(\s*\(\s*(?<item>${IDENTIFIER})\s*,\s*(?<index>${IDENTIFIER})\s*\)\s*=>\s*`,
    String.raw`\(\s*(?<state>${IDENTIFIER})\s*\[\s*\k<index>\s*\]\s*\?\s*(?<checked>${QUOTED_STRING})\s*:\s*(?<unchecked>${QUOTED_STRING})\s*\)`,
    String.raw`\s*\+\s*\k<item>\s*\)\s*\.\s*join\s*\(\s*(?<separator>${QUOTED_STRING})\s*\)\s*\)\s*$`,
  ].join(""));
  const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const MAX_BLOCK_LENGTH = 100000;
  const MAX_EXPANDED_BLOCK_LENGTH = 500000;
  const MAX_NODES = 700;
  const MAX_DEPTH = 16;
  const MAX_EACH_ITEMS = 50;
  const MAX_RANGE_ITEMS = 256;
  const MAX_EACH_DEPTH = 6;
  const DYNAMIC_LOOP_EXPRESSION = Symbol("dynamicLoopExpression");
  let renderedBlockSequence = 0;

  const ICONS = Object.freeze({
    "file-archive": `
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/>
      <path d="M14 2v6h6M9 13h6M10 17h4"/>`,
    "check-circle": `
      <circle cx="12" cy="12" r="9"/>
      <path d="m8.5 12 2.25 2.25L15.75 9"/>`,
    "check-circle-filled": `
      <path fill="currentColor" fill-rule="evenodd" stroke="none" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.03 7.28a.75.75 0 0 0-1.06-1.06l-4.72 4.72-1.72-1.72a.75.75 0 0 0-1.06 1.06l2.25 2.25a.75.75 0 0 0 1.06 0l5.25-5.25Z"/>`,
    "circle-check": `
      <circle cx="12" cy="12" r="9"/>
      <path d="m8.5 12 2.25 2.25L15.75 9"/>`,
    clock: `
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 7v5l3 2"/>`,
    check: `<path d="m5 12 4 4L19 6"/>`,
    "circle-dot": `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2" fill="currentColor"/>`,
    circle: `<circle cx="12" cy="12" r="9"/>`,
    "circle-help": `<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4.5 2.6c-1.5.8-1.5 1.4-1.5 2.4m0 3h.01"/>`,
    monitor: `<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8"/>`,
    lock: `<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>`,
    "lock-open": `<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2m-3.5 9v3"/>`,
    database: `<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>`,
    "shield-check": `<path d="M12 22s8-4 8-11V6l-8-3-8 3v5c0 7 8 11 8 11Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>`,
    "key-round": `<circle cx="8" cy="15" r="5"/><path d="m11.5 11.5 7-7 2 2-2 2 2 2-2 2-2-2-3 3"/>`,
    cpu: `
      <rect x="6" y="6" width="12" height="12" rx="2"/><rect x="10" y="10" width="4" height="4" rx="1"/>
      <path d="M9 3v3m6-3v3m-6 12v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/>`,
    wifi: `<path d="M3 9a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0M9 15a5 5 0 0 1 6 0m-3 3h.01"/>`,
    bluetooth: `<path d="m7 7 10 10-5 4V3l5 4L7 17"/>`,
    "door-open": `<path d="M3 21h18M6 21V4a1 1 0 0 1 1-1h11v18M6 21V6l9-3v18M11 12h.01"/>`,
    "arrow-left-right": `<path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4"/>`,
    router: `<rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 14V9m10 5V9M4 6a5 5 0 0 1 6 0m4 0a5 5 0 0 1 6 0M7 18h.01M11 18h.01"/>`,
    plus: `<path d="M12 5v14M5 12h14"/>`,
    minus: `<path d="M5 12h14"/>`,
    copy: `<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>`,
    download: `
      <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M5 21h14"/>`,
    file: `
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/>
      <path d="M14 2v6h6"/>`,
    info: `
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 11v5M12 8h.01"/>`,
    "alert-triangle": `
      <path d="M10.3 3.7 2.5 17.2A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.8L13.7 3.7a2 2 0 0 0-3.4 0Z"/>
      <path d="M12 9v4M12 17h.01"/>`,
    "external-link": `
      <path d="M15 4h5v5M10 14 20 4M20 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h6"/>`,
    house: `
      <path d="m3 11 9-8 9 8"/>
      <path d="M5 10v10h14V10M9 20v-6h6v6"/>`,
    home: `
      <path d="m3 11 9-8 9 8"/>
      <path d="M5 10v10h14V10M9 20v-6h6v6"/>`,
    "car-front": `
      <path d="m5 11 1.4-4.2A2 2 0 0 1 8.3 5h7.4a2 2 0 0 1 1.9 1.8L19 11"/>
      <path d="M4 11h16v7H4zM6 18v2M18 18v2M7 14h.01M17 14h.01"/>`,
    "arrow-down": `
      <path d="M12 4v16M6 14l6 6 6-6"/>`,
  });

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function decodeQuotedValue(value) {
    return String(value || "").replace(/\\([\\"'nrt])/g, (_match, character) => {
      if (character === "n") return "\n";
      if (character === "r") return "\r";
      if (character === "t") return "\t";
      return character;
    });
  }

  function findDirectiveEnd(source, start) {
    let depth = 0;
    let quote = "";
    let escaped = false;

    for (let i = start; i < source.length; i += 1) {
      const character = source[i];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (character === "\\") {
          escaped = true;
        } else if (character === quote) {
          quote = "";
        }
        continue;
      }

      if (character === "\"" || character === "'" || character === "`") {
        quote = character;
        continue;
      }
      if (character === "{") depth += 1;
      if (character === "}") {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
    }

    return -1;
  }

  function parseLiteralArray(source) {
    const input = source.slice(1, -1).trim();
    const values = [];
    const pattern = /\s*(?:"((?:\\.|[^"\\\r\n])*)"|'((?:\\.|[^'\\\r\n])*)'|(true|false)|([+\-\d.eE]+))\s*(?:,|$)/gy;
    while (pattern.lastIndex < input.length) {
      const match = pattern.exec(input);
      if (!match || values.length === MAX_EACH_ITEMS) return null;
      let value = decodeQuotedValue(match[1] ?? match[2]);
      if (match[4] !== undefined) value = parseNumber(match[4]);
      else if (match[3] !== undefined) value = match[3] === "true";
      if (value === undefined) return null;
      values.push(value);
    }
    return values;
  }

  function parseCollectionDeclaration(declaration, context) {
    const match = declaration.match(/^const\s+([a-zA-Z_$][\w$]*)\s*=\s*(\[([\s\S]*)\])\s*;?$/);
    if (!match) return false;

    const literals = parseLiteralArray(match[2]);
    if (literals) {
      context.collections[match[1]] = literals;
      return true;
    }
    if (!match[3].trimStart().startsWith("{")) return false;

    const items = [];
    const objectPattern = /\{([^{}]*)\}/g;
    let objectMatch;
    while ((objectMatch = objectPattern.exec(match[3])) && items.length < MAX_EACH_ITEMS) {
      const item = Object.create(null);
      const fieldPattern = /([a-zA-Z_$][\w$]*)\s*:\s*(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)'|(true|false|null|[+\-\d.eE]+))/g;
      let fieldMatch;
      while ((fieldMatch = fieldPattern.exec(objectMatch[1]))) {
        const [, key, doubleQuoted, singleQuoted, primitive] = fieldMatch;
        if (primitive === "true" || primitive === "false") item[key] = primitive === "true";
        else if (primitive === "null") item[key] = null;
        else if (primitive !== undefined) item[key] = parseNumber(primitive);
        else item[key] = decodeQuotedValue(doubleQuoted ?? singleQuoted);
      }
      if (Object.keys(item).length) items.push(item);
    }

    if (!items.length) return false;
    context.collections[match[1]] = items;
    return true;
  }

  function parseBodyDeclaration(declaration, context) {
    const checklist = declaration.match(new RegExp(
      String.raw`^const\s+\[\s*(${IDENTIFIER})\s*,\s*(${IDENTIFIER})\s*\]\s*=\s*(?:DIL\.)?useState\s*\(\s*(?:(${IDENTIFIER})\s*\.\s*map\s*\(\s*\(\s*\)\s*=>\s*false\s*\)|(\[[^\]]*\]))\s*\)\s*;?$`
    ));
    if (checklist) {
      const [, state, setter, collection, literal] = checklist;
      const initial = literal && parseLiteralArray(literal);
      if (literal && !initial) return false;
      if (literal && !initial.every((item) => typeof item === "boolean")) {
        context.states[state] = { value: initial, setter };
        return true;
      }
      context.states[state] = { checklist: collection, initialChecks: initial, setter };
      return true;
    }

    const alias = declaration.match(CHECKLIST_ALIAS_PATTERN);
    if (alias) {
      context.checklistAliases[alias[1]] = alias[2].match(CHECKLIST_COUNT_PATTERN)[1];
      return true;
    }

    const stateMatch = declaration.match(
      /^const\s+\[\s*([a-zA-Z_$][\w$]*)\s*,\s*([a-zA-Z_$][\w$]*)\s*\]\s*=\s*(?:DIL\.)?useState\(\s*(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)'|([+\-\d.eE]+)|(true|false))\s*\)\s*;?$/
    );
    if (stateMatch) {
      let value = decodeQuotedValue(stateMatch[3] ?? stateMatch[4]);
      if (stateMatch[5] !== undefined) value = parseNumber(stateMatch[5]);
      if (stateMatch[6] !== undefined) value = stateMatch[6] === "true";
      if (value === undefined) return false;
      context.states[stateMatch[1]] = {
        value,
        setter: stateMatch[2],
      };
      return true;
    }

    const matrix = declaration.match(new RegExp(String.raw`^const\s+\[\s*(${IDENTIFIER})\s*,\s*(${IDENTIFIER})\s*\]\s*=\s*(?:DIL\.)?useState\s*\(\s*Array\.from\s*\(\s*\{\s*length\s*:\s*(\d+)\s*\}\s*,\s*\(\s*\)\s*=>\s*(\[[^\]]*\])\s*\)\s*\)\s*;?$`));
    if (matrix) {
      const [, name, setter, rows, contents] = matrix;
      const row = parseLiteralArray(contents);
      if (!row?.length || !row.every((item) => typeof item === "string") || Number(rows) * row.length > MAX_NODES) return false;
      context.states[name] = { setter, value: Array.from({ length: Number(rows) }, () => row.slice()) };
      return true;
    }

    if (parseCollectionDeclaration(declaration, context)) return true;
    const computed = declaration.match(new RegExp(String.raw`^const\s+(${IDENTIFIER})\s*=\s*([\s\S]+?)\s*;?$`));
    const ast = computed && expressions?.parse(computed[2]);
    if (!ast) return false;
    context.derived[computed[1]] = ast;
    return true;
  }

  function extractBodyContext(source, directives, excludedRanges = []) {
    const context = {
      states: Object.create(null),
      collections: Object.create(null),
      checklistAliases: Object.create(null),
      derived: Object.create(null),
    };
    let output = "";
    let cursor = 0;
    for (const { start, end, kind } of directives) {
      if (kind !== "@" || isInsideRange(start, excludedRanges)) continue;
      const declaration = source.slice(start + 6, end - 1).trim();
      if (parseBodyDeclaration(declaration, context)) {
        output += source.slice(cursor, start);
        output += "\n";
        cursor = end;
      }
    }

    return { source: output + source.slice(cursor), context };
  }

  function getUiDirectives(source, codeRanges) {
    const directives = [];
    const pattern = /\{(?:#each(?=\s)|@body(?=\s)|\/each\s*\})/g;
    let match;
    while ((match = pattern.exec(source))) {
      if (isInsideRange(match.index, codeRanges)) continue;
      const kind = match[0][1];
      const end = kind === "/" ? pattern.lastIndex : findDirectiveEnd(source, match.index);
      if (end < 0) continue;
      directives.push({ start: match.index, end, kind });
      pattern.lastIndex = end;
    }
    return directives;
  }

  function substituteLoopScalars(expression, bindings) {
    return expression.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|(?<![\w$.])([a-zA-Z_$][\w$]*)\b/g, (whole, name) => {
      const value = bindings.get(name);
      if (typeof value === "number" || typeof value === "boolean") return `(${value})`;
      return value?.[DYNAMIC_LOOP_EXPRESSION] ?? whole;
    });
  }

  function interpolateEachText(source, bindings, start, codeRanges, references) {
    if (!bindings.size) return source;
    const scope = Object.fromEntries(bindings);
    const tags = /<[a-z][\w-]*(?=[\s/>])/gi;
    let tag = tags.exec(source);
    let output = "";
    let cursor = 0;
    for (let offset = source.indexOf("{"); offset >= 0; offset = source.indexOf("{", offset + 1)) {
      if (isInsideRange(start + offset, codeRanges)) continue;
      const end = findDirectiveEnd(source, offset);
      if (end < 0) continue;
      const original = source.slice(offset + 1, end - 1).trim();
      const expression = original.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|(?<![\w$.])([a-zA-Z_$][\w$]*)\s*\.\s*([a-zA-Z_$][\w$]*)|\[\s*([a-zA-Z_$][\w$]*)\s*\]/g,
        (whole, alias, member, index) => {
          if (index && Number.isInteger(bindings.get(index))) return `[${bindings.get(index)}]`;
          return alias ? references.get(bindings.get(alias))?.[member] ?? whole : whole;
        });
      const branch = expression.match(/^(#if|:else\s+if)\s+([\s\S]+)$/);
      let prefix = offset - 1;
      while (prefix >= cursor && /\s/.test(source[prefix])) prefix -= 1;
      let tagEnd;
      while (tag && tag.index < offset) {
        tagEnd = findUiTagEnd(source, tag.index);
        if (tagEnd > offset) break;
        if (tagEnd > 0) tags.lastIndex = tagEnd;
        tag = tags.exec(source);
      }
      const attribute = tagEnd > offset && source[prefix] === "=" &&
        findUiTagEnd(`${source.slice(tag.index, offset)}>`, 0) === offset - tag.index + 1;
      const ast = expressions?.parse(branch?.[2] ?? expression);
      const value = ast && expressions.evaluate(ast, scope);
      let replacement;
      if (branch && ast && value !== undefined) {
        replacement = `{${branch[1]} ${Boolean(value)}}`;
      } else if (ast?.[0] === "field" && value === null && !attribute) {
        replacement = "";
      } else if (ast && ["string", "boolean", "number"].includes(typeof value)) {
        const text = String(value);
        // Preserve Markdown in existing object fields. Treat computed and scalar string labels as text.
        const plainString = !attribute && typeof value === "string" && ast[0] !== "field";
        const escaped = !plainString
          ? escapeHtml(text).replace(/[{}]/g, (character) => `&#${character.charCodeAt(0)};`)
          : text.replace(/[!-/:-@\x5b-\x60{-~]/g, (character) => `&#${character.charCodeAt(0)};`);
        replacement = attribute ? `"${escaped}"` : escaped;
      }
      if (replacement === undefined) {
        const substituted = substituteLoopScalars(expression, bindings);
        if (substituted !== original) replacement = `{${substituted}}`;
      }
      if (replacement !== undefined) {
        output += source.slice(cursor, offset) + replacement;
        cursor = end;
      }
      offset = end - 1;
    }
    return output + source.slice(cursor);
  }

  function resolveLoopItems(ast, scope, context, references) {
    const evaluated = expressions.evaluate(ast, scope);
    if (evaluated !== undefined || ast[0] !== "array" || ast[1].length > MAX_EACH_ITEMS) return evaluated;
    const setters = new Set(Object.values(context.states).map((state) => state.setter));
    const items = [];
    for (const entry of ast[1]) {
      if (entry[0] !== "object") return undefined;
      const item = Object.create(null);
      const aliases = Object.create(null);
      for (const [key, value] of entry[1]) {
        if (key === null) return undefined;
        const resolved = expressions.evaluate(value, scope);
        if (resolved !== undefined) item[key] = resolved;
        else if (value[0] === "name" && (Object.hasOwn(context.states, value[1]) || setters.has(value[1]))) aliases[key] = value[1];
        else return undefined;
      }
      references.set(item, aliases);
      items.push(item);
    }
    return items;
  }

  function parseEachRange(source) {
    const match = source?.match(/^Array\.from\s*\(\s*\{\s*length\s*:\s*(\d+)\s*\}\s*,\s*\(\s*[a-zA-Z_$][\w$]*\s*,\s*([a-zA-Z_$][\w$]*)\s*\)\s*=>\s*\2\s*\)$/);
    const length = Number(match?.[1]);
    return length <= MAX_RANGE_ITEMS ? Array.from({ length }, (_item, index) => index) : null;
  }

  function expandEachDirectives(markup, context) {
    const { codeRanges, directives } = scanUiSyntax(markup);
    const root = { children: [] };
    const stack = [root];
    for (const directive of directives) {
      if (directive.kind === "#") {
        const header = markup.slice(directive.start + 6, directive.end - 1).trim();
        const match = header.match(new RegExp(String.raw`^([\s\S]+)\s+as\s+(${IDENTIFIER})(?:\s*,\s*(${IDENTIFIER}))?$`));
        const source = match?.[1].trim();
        const ast = expressions?.parse(source);
        const literal = source?.startsWith("[") ? parseLiteralArray(source) : null;
        const range = parseEachRange(source);
        const predicate = ast?.[0] === "call" && ast[1] === "filter" && ast[2][0] === "name" && ast[3][0]?.[0] === "predicate" ? ast[3][0] : null;
        stack.push({ start: directive.start, bodyStart: directive.end, alias: match?.[2], index: match?.[3], source, ast, literal, range, predicate, children: [] });
      } else if (directive.kind === "/" && stack.length > 1) {
        const loop = stack.pop();
        loop.bodyEnd = directive.start;
        loop.end = directive.end;
        stack[stack.length - 1].children.push(loop);
      }
    }
    if (!root.children.length) return markup;

    let remainingLength = MAX_EXPANDED_BLOCK_LENGTH;
    const references = new WeakMap();
    function expand(start, end, loops, bindings, depth) {
      let output = "";
      function append(text) {
        remainingLength -= Math.max(text.length, 1);
        output += text;
      }
      for (const loop of loops) {
        append(interpolateEachText(markup.slice(start, loop.start), bindings, start, codeRanges, references));
        const collection = loop.range ?? loop.literal ?? (loop.predicate ? context.collections[loop.ast[2][1]]
          : loop.ast ? resolveLoopItems(loop.ast, { ...context.collections, ...Object.fromEntries(bindings) }, context, references) : context.collections[loop.source]);
        const stateArray = loop.ast?.[0] === "name" && !bindings.has(loop.source)
          ? context.states[loop.source]?.value : undefined;
        const dynamicSource = loop.source && substituteLoopScalars(loop.source, bindings);
        const dynamicAst = dynamicSource && expressions?.parse(dynamicSource);
        const initialValues = { ...context.collections, ...Object.fromEntries(Object.entries(context.states).map(([name, state]) => [name, state.value])) };
        const dynamicItems = !Array.isArray(collection) && dynamicAst?.[0] === "call" && dynamicAst[1] === "from"
          ? expressions.evaluate(dynamicAst, initialValues) : undefined;
        if (depth < MAX_EACH_DEPTH && Array.isArray(stateArray) && stateArray.length <= MAX_EACH_ITEMS) {
          for (const index of stateArray.keys()) {
            const scope = new Map(bindings).set(loop.alias, { [DYNAMIC_LOOP_EXPRESSION]: `${loop.source}[${index}]` });
            if (loop.index) scope.set(loop.index, index);
            output += expand(loop.bodyStart, loop.bodyEnd, loop.children, scope, depth + 1);
          }
        } else if (depth < MAX_EACH_DEPTH && Array.isArray(dynamicItems) && dynamicItems.length <= MAX_EACH_ITEMS) {
          for (let index = 0; index < MAX_EACH_ITEMS; index++) {
            const scope = new Map(bindings).set(loop.alias, { [DYNAMIC_LOOP_EXPRESSION]: `(${dynamicSource})[${index}]` });
            if (loop.index) scope.set(loop.index, index);
            append(conditionTag({ ast: ["binary", "<", ["literal", index], ["field", "length", dynamicAst]] }));
            output += expand(loop.bodyStart, loop.bodyEnd, loop.children, scope, depth + 1);
            append("</cgo-condition>");
          }
        } else if (!Array.isArray(collection) || collection.length > (loop.range ? MAX_RANGE_ITEMS : MAX_EACH_ITEMS) || depth === MAX_EACH_DEPTH) {
          append(markup.slice(loop.start, loop.end));
        } else {
          for (const [index, item] of collection.entries()) {
            if (remainingLength < 0) break;
            const scope = new Map(bindings).set(loop.alias, item);
            if (loop.index) scope.set(loop.index, index);
            const content = expand(loop.bodyStart, loop.bodyEnd, loop.children, scope, depth + 1);
            if (loop.predicate) {
              const [, parameter, ast] = loop.predicate;
              const condition = { ast, locals: { ...Object.fromEntries(scope), [parameter]: item } };
              append(conditionTag(condition));
              output += content;
              append("</cgo-condition>");
            } else {
              output += content;
            }
          }
        }
        if (remainingLength < 0) return "";
        start = loop.end;
      }
      append(interpolateEachText(markup.slice(start, end), bindings, start, codeRanges, references));
      return output;
    }

    const expanded = expand(0, markup.length, root.children, new Map(), 0);
    return remainingLength < 0 ? markup : expanded;
  }

  function conditionTag(binding) {
    return `<cgo-condition data="${encodeURIComponent(JSON.stringify(binding))}">`;
  }

  function expandConditions(markup) {
    if (!expressions) return markup;
    const { codeRanges } = scanUiSyntax(markup);
    const pattern = /\{(?:#if\s+|:else(?:\s+if\s+|\s*(?=\}))|\/if\s*(?=\}))/g;
    const stack = [];
    let output = "";
    let cursor = 0;
    let match;
    while ((match = pattern.exec(markup))) {
      if (isInsideRange(match.index, codeRanges)) continue;
      const end = findDirectiveEnd(markup, match.index);
      if (end < 0) return markup;
      pattern.lastIndex = end;
      if (stack.at(-1)?.visible !== false) output += markup.slice(cursor, match.index);
      cursor = end;
      const token = match[0];
      if (token.startsWith("{/")) {
        if (!stack.length) return markup;
        if (stack.pop().wrapped) output += "</cgo-condition>";
        continue;
      }
      if (token.startsWith("{#")) stack.push({ parentVisible: stack.at(-1)?.visible !== false, previous: [] });
      else if (stack.at(-1)?.wrapped) output += "</cgo-condition>";
      const frame = stack.at(-1);
      if (!frame) return markup;
      const condition = markup.slice(match.index + token.length, end - 1).trim();
      const ast = condition ? expressions.parse(condition) : ["literal", true];
      if (!ast) return markup;
      const branch = frame.previous.reduceRight((current, earlier) => ["binary", "&&", ["unary", "!", earlier], current], ast);
      frame.previous.push(ast);
      const staticValue = expressions.evaluate(branch, {});
      frame.visible = frame.parentVisible && (staticValue === undefined || Boolean(staticValue));
      frame.wrapped = frame.visible && staticValue === undefined;
      if (frame.wrapped) output += conditionTag({ ast: branch });
    }
    return stack.length ? markup : output + markup.slice(cursor);
  }

  function tokenizeExpression(source) {
    const tokens = [];
    const input = String(source || "");
    let index = 0;

    while (index < input.length) {
      const character = input[index];
      if (/\s/.test(character)) {
        index += 1;
        continue;
      }
      if (input.startsWith("===", index)) {
        tokens.push({ type: "operator", value: "===" });
        index += 3;
        continue;
      }
      if (character === "?" || character === ":") {
        tokens.push({ type: "operator", value: character });
        index += 1;
        continue;
      }
      if (character === "\"" || character === "'") {
        const quote = character;
        let value = "";
        let closed = false;
        index += 1;
        while (index < input.length) {
          const current = input[index];
          if (current === "\\" && index + 1 < input.length) {
            value += decodeQuotedValue(input.slice(index, index + 2));
            index += 2;
            continue;
          }
          if (current === quote) {
            closed = true;
            index += 1;
            break;
          }
          value += current;
          index += 1;
        }
        if (!closed) return null;
        tokens.push({ type: "literal", value });
        continue;
      }

      const identifier = input.slice(index).match(/^[a-zA-Z_$][\w$]*/);
      if (!identifier) return null;
      tokens.push({ type: "identifier", value: identifier[0] });
      index += identifier[0].length;
    }

    return tokens;
  }

  function parseConditionalExpression(source) {
    const tokens = tokenizeExpression(source);
    if (!tokens?.length) return null;
    let index = 0;

    function parsePrimary() {
      const token = tokens[index];
      if (!token || (token.type !== "literal" && token.type !== "identifier")) return null;
      index += 1;
      return { type: token.type, value: token.value };
    }

    function parseEquality() {
      const left = parsePrimary();
      if (!left) return null;
      if (tokens[index]?.value !== "===") return left;
      index += 1;
      const right = parsePrimary();
      return right ? { type: "equality", left, right } : null;
    }

    function parseConditional() {
      const test = parseEquality();
      if (!test) return null;
      if (tokens[index]?.value !== "?") return test;
      index += 1;
      const consequent = parseConditional();
      if (!consequent || tokens[index]?.value !== ":") return null;
      index += 1;
      const alternate = parseConditional();
      return alternate ? { type: "conditional", test, consequent, alternate } : null;
    }

    const expression = parseConditional();
    return expression && index === tokens.length ? expression : null;
  }

  function evaluateExpression(node, values) {
    if (!node) return "";
    if (node.type === "literal") return node.value;
    if (node.type === "identifier") return values[node.value] ?? "";
    if (node.type === "equality") {
      return evaluateExpression(node.left, values) === evaluateExpression(node.right, values);
    }
    if (node.type === "conditional") {
      return evaluateExpression(node.test, values)
        ? evaluateExpression(node.consequent, values)
        : evaluateExpression(node.alternate, values);
    }
    return "";
  }

  function collectExpressionIdentifiers(node, output = new Set()) {
    if (!node) return output;
    if (node.type === "identifier") output.add(node.value);
    if (node.left) collectExpressionIdentifiers(node.left, output);
    if (node.right) collectExpressionIdentifiers(node.right, output);
    if (node.test) collectExpressionIdentifiers(node.test, output);
    if (node.consequent) collectExpressionIdentifiers(node.consequent, output);
    if (node.alternate) collectExpressionIdentifiers(node.alternate, output);
    return output;
  }

  function normalizeAttributeValue(value) {
    if (value === true) return true;
    return String(value ?? "").trim().toLowerCase();
  }

  function parseNumber(value) {
    const text = String(value ?? "").trim();
    if (!NUMBER_PATTERN.test(text)) return undefined;
    const numeric = Number(text);
    return Number.isFinite(numeric) ? numeric : undefined;
  }

  function parseAttributes(rawTag, tagName) {
    const attrs = Object.create(null);
    const body = rawTag
      .replace(new RegExp(`^<\\s*${tagName}\\b`, "i"), "")
      .replace(/\/?>\s*$/, "");
    const attrPattern = /[a-zA-Z][\w-]*/g;
    const valuePattern = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s"'=<>`{}]+)/y;
    let match;

    while ((match = attrPattern.exec(body))) {
      const name = match[0].toLowerCase();
      const equals = body.slice(attrPattern.lastIndex).match(/^\s*=\s*/);
      if (!equals) {
        attrs[name] = true;
        continue;
      }
      const start = attrPattern.lastIndex + equals[0].length;
      if (body[start] === "{") {
        const end = findDirectiveEnd(body, start);
        if (end < 0) break;
        attrs[name] = body.slice(start + 1, end - 1);
        attrPattern.lastIndex = end;
        continue;
      }
      valuePattern.lastIndex = start;
      const value = valuePattern.exec(body);
      if (!value) break;
      attrs[name] = value[1] ?? value[2] ?? value[3];
      attrPattern.lastIndex = valuePattern.lastIndex;
    }

    return attrs;
  }

  function appendText(parent, value) {
    if (!value) return;
    const previous = parent.children[parent.children.length - 1];
    if (previous?.type === "text") {
      previous.value += value;
      return;
    }
    parent.children.push({ type: "text", value });
  }

  function parseComponent(markup) {
    if (typeof markup !== "string" || !markup.trim() || markup.length > MAX_EXPANDED_BLOCK_LENGTH) {
      return null;
    }

    const rootNode = { type: "root", children: [] };
    const stack = [rootNode];
    const tokenPattern = new RegExp(`<\\/?(${[...SUPPORTED_TAGS, "svg"].join("|")})(?=[\\s/>])`, "gi");
    const { protectedRanges, appBlocks } = scanUiSyntax(markup);
    let cursor = 0;
    let nodeCount = 0;
    let match;

    while ((match = tokenPattern.exec(markup))) {
      const appBlock = appBlocks.get(match.index);
      if (!appBlock && isInsideRange(match.index, protectedRanges)) continue;
      const tagEnd = findUiTagEnd(markup, match.index);
      if (tagEnd < 0) return null;
      appendText(stack[stack.length - 1], markup.slice(cursor, match.index));
      cursor = tokenPattern.lastIndex = tagEnd;

      const rawTag = markup.slice(match.index, tagEnd);
      const closing = /^<\s*\//.test(rawTag);
      const tag = match[1].toLowerCase();

      if (appBlock) {
        nodeCount += 1;
        if (nodeCount > MAX_NODES || stack.length > MAX_DEPTH) return null;
        stack.at(-1).children.push({
          type: "element",
          tag,
          attrs: parseAttributes(rawTag, tag),
          children: [],
          preview: markup.slice(tagEnd, appBlock.bodyEnd),
        });
        cursor = tokenPattern.lastIndex = appBlock.end;
        continue;
      }

      if (tag === "appblock") return null;

      // SVG has a <text> element that otherwise collides with CGO's own
      // <text> component. Preserve the complete graphic as one opaque node;
      // the caller's normal Markdown path will sanitize it before rendering.
      if (tag === "svg" && !closing) {
        const end = findComponentEnd(markup, match.index, "svg");
        if (end < 0) return null;

        nodeCount += 1;
        if (nodeCount > MAX_NODES || stack.length > MAX_DEPTH) return null;
        stack[stack.length - 1].children.push({
          type: "svg",
          markup: markup.slice(match.index, end),
        });
        cursor = end;
        tokenPattern.lastIndex = end;
        continue;
      }

      if (!SUPPORTED_TAGS.has(tag)) return null;

      if (closing) {
        if (stack.length === 1 || stack[stack.length - 1].tag !== tag) {
          return null;
        }
        stack.pop();
        continue;
      }

      nodeCount += 1;
      if (nodeCount > MAX_NODES || stack.length > MAX_DEPTH) return null;

      const node = {
        type: "element",
        tag,
        attrs: parseAttributes(rawTag, tag),
        children: [],
      };
      stack[stack.length - 1].children.push(node);

      const selfClosing = /\/\s*>$/.test(rawTag) || VOID_TAGS.has(tag);
      if (!selfClosing) stack.push(node);
    }

    appendText(stack[stack.length - 1], markup.slice(cursor));
    if (stack.length !== 1) return null;

    const meaningful = rootNode.children.filter(
      (node) => node.type !== "text" || node.value.trim()
    );
    if (meaningful.length !== 1 || meaningful[0].type !== "element") {
      return null;
    }

    return meaningful[0];
  }

  function parseBlock(markup) {
    const component = parseComponent(markup);
    return component?.tag === "box" || component?.tag === "card" ? component : null;
  }

  function getFencedCodeRanges(source) {
    const ranges = [];
    const lines = String(source || "").split("\n");
    let offset = 0;
    let open = null;

    for (const line of lines) {
      const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (!open && marker) {
        open = {
          start: offset,
          character: marker[1][0],
          length: marker[1].length,
        };
      } else if (open && marker) {
        const value = marker[1];
        if (value[0] === open.character && value.length >= open.length) {
          ranges.push([open.start, offset + line.length]);
          open = null;
        }
      }
      offset += line.length + 1;
    }

    if (open) ranges.push([open.start, String(source || "").length]);
    return ranges;
  }

  function getMarkdownCodeRanges(source, ignoredTickRanges = []) {
    const input = String(source || "");
    const ranges = getFencedCodeRanges(input);
    const tickRuns = Array.from(input.matchAll(/`+/g)).filter(
      (match) => !isInsideRange(match.index, ignoredTickRanges)
    );

    for (let index = 0; index < tickRuns.length; index += 1) {
      const opening = tickRuns[index];
      if (isInsideRange(opening.index, ranges)) continue;

      for (let closingIndex = index + 1; closingIndex < tickRuns.length; closingIndex += 1) {
        const closing = tickRuns[closingIndex];
        if (isInsideRange(closing.index, ranges)) continue;
        if (closing[0].length !== opening[0].length) continue;
        ranges.push([opening.index, closing.index + closing[0].length]);
        index = closingIndex;
        break;
      }
    }

    return ranges.sort((left, right) => left[0] - right[0]);
  }

  function isInsideRange(index, ranges) {
    return ranges.some(([start, end]) => index >= start && index < end);
  }

  function findAppBlocks(source, codeRanges) {
    const apps = new Map();
    const open = /<appblock(?=[\s>])/gi;
    const boundary = /<!--[^]*?-->|<\/appblock\s*>|<(script|style)(?=[\s>])/gi;
    let match;
    while ((match = open.exec(source))) {
      if (isInsideRange(match.index, codeRanges)) continue;
      const start = findUiTagEnd(source, match.index);
      if (start < 0) continue;
      boundary.lastIndex = start;
      let token;
      while ((token = boundary.exec(source))) {
        if (token[1]) {
          const end = new RegExp(`</${token[1]}\\s*>`, "gi");
          end.lastIndex = boundary.lastIndex;
          if (!end.exec(source)) break;
          boundary.lastIndex = end.lastIndex;
        } else if (token[0].startsWith("</")) {
          apps.set(match.index, { bodyEnd: token.index, end: boundary.lastIndex });
          open.lastIndex = boundary.lastIndex;
          break;
        }
      }
      if (!apps.has(match.index)) break;
    }
    return apps;
  }

  function scanUiSyntax(source) {
    let codeRanges = getMarkdownCodeRanges(source);
    const appBlocks = findAppBlocks(source, codeRanges);
    const appRanges = [...appBlocks].map(([start, app]) => [start, app.end]);
    if (appRanges.length) codeRanges = [...getMarkdownCodeRanges(source, appRanges), ...appRanges];
    let directives = getUiDirectives(source, codeRanges);
    const directiveTicks = directives
      .filter(({ start, end }) => source.slice(start, end).includes("`"))
      .map(({ start, end }) => [start, end]);
    if (directiveTicks.length) {
      codeRanges = [...getMarkdownCodeRanges(source, [...directiveTicks, ...appRanges]), ...appRanges];
      directives = getUiDirectives(source, codeRanges);
    }
    const protectedRanges = [...codeRanges, ...directives.map(({ start, end }) => [start, end])]
      .sort((left, right) => left[0] - right[0]);
    return { codeRanges, directives, protectedRanges, appBlocks };
  }

  function escapeMarkdownLabel(value) {
    return String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/([\[\]])/g, "\\$1")
      .trim();
  }

  function renderFallbackLink(rawTag) {
    const attrs = parseAttributes(rawTag, "Link");
    const url = String(attrs.url || attrs.href || "").trim();
    if (!/^https?:\/\/[^\s<>]+$/i.test(url)) return "";

    const label = escapeMarkdownLabel(attrs.title || attrs.label || url);
    return label ? `[${label}](<${url}>)` : "";
  }

  function renderFallbackEntity(rawTag) {
    const attrs = parseAttributes(rawTag, "Entity");
    return String(attrs.value || attrs.title || attrs.name || "").trim();
  }

  function renderFallbackCodeBlock(rawTag, content) {
    const attrs = parseAttributes(rawTag, "CodeBlock");
    const language = /^[A-Za-z0-9_+-]{1,32}$/.test(String(attrs.language || ""))
      ? String(attrs.language)
      : "";
    let longestTicks = 0;
    for (const match of String(content || "").matchAll(/`+/g)) {
      longestTicks = Math.max(longestTicks, match[0].length);
    }
    const fence = "`".repeat(Math.max(3, longestTicks + 1));
    return `\n\n${fence}${language}\n${String(content || "").trim()}\n${fence}\n\n`;
  }

  function findUiTagEnd(source, start) {
    let quote = "";
    let escaped = false;
    let braceDepth = 0;

    for (let index = start + 1; index < source.length; index += 1) {
      const character = source[index];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (character === "\\") {
          escaped = true;
        } else if (character === quote) {
          quote = "";
        }
        continue;
      }

      if (character === "\"" || character === "'" || character === "`") {
        quote = character;
        continue;
      }
      if (character === "{") braceDepth += 1;
      if (character === "}") braceDepth = Math.max(0, braceDepth - 1);
      if (character === "<" && braceDepth === 0) return -1;
      if (character === ">" && braceDepth === 0) return index + 1;
    }

    return -1;
  }

  function stripUiWrapperTags(segment, inCard) {
    const input = String(segment || "");
    if (inCard) return input;
    const tagPattern = /<\/?(?:button|label)\b/gi;
    let output = "";
    let cursor = 0;
    let match;

    while ((match = tagPattern.exec(input))) {
      const end = findUiTagEnd(input, match.index);
      if (end < 0) break;
      output += input.slice(cursor, match.index);
      cursor = end;
      tagPattern.lastIndex = end;
    }

    output += input.slice(cursor);
    return output;
  }

  function stripUiControlSyntax(segment) {
    return String(segment || "")
      .replace(
        /^[\t ]*\{\s*(?:#(?:if|each|await|key)\b[^\n]*|:(?:else|then|catch)\b[^\n]*|\/(?:if|each|await|key)\s*|@(?:body|html|debug|const)\b[^\n]*)\}[\t ]*(?:\r?\n|$)/gim,
        ""
      )
      .replace(
        /^[\t ]*\{\s*[A-Za-z_$][^{}\n]*(?:=>|===?|!==?|&&|\|\||\.[A-Za-z_$][\w$]*|\?)[^{}\n]*\}[\t ]*(?:\r?\n|$)/gm,
        ""
      );
  }

  function normalizeChatgptUiSegment(segment, inCard) {
    const normalized = String(segment || "")
      .replace(/<Link\b[^<>]*\/?>/gi, (tag) => renderFallbackLink(tag))
      .replace(/<Entity\b[^<>]*\/?>/gi, (tag) => renderFallbackEntity(tag))
      .replace(/<(?:AsyncImage|Cite|MemoryCite|FileNavList)\b[^<>]*\/?>/gi, "")
      // Future ChatGPT components conventionally use PascalCase. Strip only
      // their wrappers while retaining any human-readable child content.
      .replace(/<\/?([A-Z][A-Za-z0-9-]*)\b[^<>]*\/?>/g, (tag, name) => name.toLowerCase() === "chart" ? tag : "");
    return stripUiWrapperTags(normalized, inCard);
  }

  /**
   * Convert unsupported ChatGPT UI components to readable Markdown without
   * altering literal examples inside Markdown code spans or fenced blocks.
   * Supported rich-layout tags are left intact for the normal renderer.
   *
   * @param {string} source - Original assistant message text.
   * @returns {string} Message text with graceful fallbacks for UI artifacts.
   */
  function normalizeChatgptUiArtifacts(source) {
    const original = String(source || "");
    const syntax = scanUiSyntax(original);
    const input = original.replace(/<CodeBlock\b([^<>]*)>([\s\S]*?)<\/CodeBlock\s*>/gi,
      (whole, _attrs, content, index) => isInsideRange(index, syntax.protectedRanges)
        ? whole
        : renderFallbackCodeBlock(whole.slice(0, whole.indexOf(">") + 1), content)
    );
    const { protectedRanges } = input === original ? syntax : scanUiSyntax(input);
    const cards = getCardRanges(input, protectedRanges);

    function normalizeRange(from, to, inCard) {
      let output = "";
      let cursor = from;
      for (const [start, end] of protectedRanges) {
        if (start >= to) break;
        const protectedStart = Math.max(start, cursor);
        const protectedEnd = Math.min(end, to);
        if (protectedEnd <= cursor) continue;
        output += normalizeChatgptUiSegment(input.slice(cursor, protectedStart), inCard);
        output += input.slice(protectedStart, protectedEnd);
        cursor = protectedEnd;
      }
      return output + normalizeChatgptUiSegment(input.slice(cursor, to), inCard);
    }

    let output = "";
    let cursor = 0;
    for (const [start, end] of cards) {
      output += normalizeRange(cursor, start, false);
      output += normalizeRange(start, end, true);
      cursor = end;
    }
    return output + normalizeRange(cursor, input.length, false);
  }

  function findComponentEnd(source, start, tagName, excludedRanges = []) {
    const tokenPattern = /<\/?([a-zA-Z][\w-]*)(?=[\s/>])/g;
    tokenPattern.lastIndex = start;
    let depth = 0;
    let match;

    while ((match = tokenPattern.exec(source))) {
      if (isInsideRange(match.index, excludedRanges)) continue;
      const end = findUiTagEnd(source, match.index);
      if (end < 0) {
        if (match.index === start) return -1;
        continue;
      }
      tokenPattern.lastIndex = end;
      if (match[1].toLowerCase() !== tagName) continue;
      if (match[0].startsWith("</")) {
        depth -= 1;
        if (depth < 0) return -1;
        if (depth === 0) return end;
      } else if (/\/\s*>$/.test(source.slice(match.index, end))) {
        if (match.index === start) return end;
      } else {
        depth += 1;
      }
    }

    return -1;
  }

  function getCardRanges(source, protectedRanges) {
    const ranges = [];
    const pattern = /<card(?=[\s>])/gi;
    let match;
    while ((match = pattern.exec(source))) {
      if (isInsideRange(match.index, protectedRanges)) continue;
      const end = findComponentEnd(source, match.index, "card", protectedRanges);
      if (end < 0) continue;
      ranges.push([match.index, end]);
      pattern.lastIndex = end;
    }
    return ranges;
  }

  function extractBlocks(source) {
    const input = typeof source === "string" ? source : "";
    const syntax = scanUiSyntax(input);
    const body = extractBodyContext(input, syntax.directives, getCardRanges(input, syntax.protectedRanges));
    const workingSource = body.source;
    const { protectedRanges: ranges, appBlocks } = workingSource === input ? syntax : scanUiSyntax(workingSource);
    const openPattern = new RegExp(`<(${BLOCK_TAGS.join("|")})(?=[\\s>])`, "gi");
    const blocks = [];
    let output = "";
    let cursor = 0;
    let match;

    while ((match = openPattern.exec(workingSource))) {
      const appBlock = appBlocks.get(match.index);
      if (!appBlock && isInsideRange(match.index, ranges)) continue;

      const rootTag = String(match[1] || "").toLowerCase();
      const end = appBlock?.end ?? findComponentEnd(workingSource, match.index, rootTag, ranges);
      if (end < 0) continue;

      const markup = workingSource.slice(match.index, end);
      if (markup.length > MAX_BLOCK_LENGTH) continue;
      const local = extractBodyContext(markup, scanUiSyntax(markup).directives);
      const context = {
        states: Object.assign(Object.create(null), body.context.states, local.context.states),
        collections: Object.assign(Object.create(null), body.context.collections, local.context.collections),
        checklistAliases: Object.assign(Object.create(null), body.context.checklistAliases, local.context.checklistAliases),
        derived: Object.assign(Object.create(null), body.context.derived, local.context.derived),
      };
      const expandedMarkup = expandConditions(expandEachDirectives(local.source, context));
      const ast = parseComponent(expandedMarkup);
      if (!ast || ast.tag !== rootTag) continue;

      const token = `\uE110CGORICHBLOCK${blocks.length}\uE111`;
      output += workingSource.slice(cursor, match.index);
      const inline = rootTag === "text" || rootTag === "badge" || rootTag === "underline";
      output += inline ? token : `\n\n${token}\n\n`;
      blocks.push({ token, ast, markup, context, inline });
      cursor = end;
      openPattern.lastIndex = end;
    }

    output = blocks.length ? output + workingSource.slice(cursor) : input;
    if (root.CGORichVisuals) {
      const ranges = getMarkdownCodeRanges(output);
      output = output.replace(/\\\(([^\n]+?)\\\)|\\\[([\s\S]+?)\\\]/g, (literal, inline, block, index) => {
        if (isInsideRange(index, ranges)) return literal;
        const token = `\uE110CGORICHBLOCK${blocks.length}\uE111`;
        blocks.push({ token, ast: { type: "math", source: inline ?? block, display: block !== undefined }, inline: inline !== undefined });
        return inline === undefined ? `\n\n${token}\n\n` : token;
      });
    }
    return { source: output, blocks };
  }

  function addEnumClass(classes, prefix, value, allowed) {
    const normalized = normalizeAttributeValue(value);
    if (allowed.includes(normalized)) classes.push(`${prefix}-${normalized}`);
  }

  function addColorClass(classes, value) {
    addEnumClass(
      classes,
      "cgo-rich-color",
      value,
      ["primary", "secondary", "tertiary", "success", "warning", "danger", "subtle", "info"]
    );
  }

  function dynamicColor(value, renderContext) {
    const ast = expressions?.parse(value);
    const binding = ast && dynamicBinding(ast, renderContext);
    const initial = binding && readDynamic(binding, renderContext);
    return typeof initial === "string"
      ? { value: initial, attribute: ` data-cgo-rich-color-expression="${escapeHtml(JSON.stringify(binding))}"` }
      : { value, attribute: "" };
  }

  function textAlignment(value) {
    const align = normalizeAttributeValue(value);
    return ["left", "right", "center", "start", "end"].includes(align) ? styleAttribute([`text-align:${align}`]) : "";
  }

  function hexColor(value) {
    const color = normalizeAttributeValue(value);
    return /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(color) ? color : "";
  }

  function styleAttribute(styles) {
    return styles.length ? ` style="${styles.join(";")}"` : "";
  }

  function renderBoxStyles(attrs, checklistPercent, borderStyles) {
    const styles = [];
    for (const property of ["width", "height"]) {
      if (property === "width" && checklistPercent !== undefined) {
        styles.push(`width:${checklistPercent}%`);
        continue;
      }
      const value = String(attrs[property] ?? attrs.size ?? "").trim();
      const unit = value.match(/(?:px|%)$/i)?.[0] || "";
      const size = parseNumber(unit ? value.slice(0, -unit.length) : value);
      if (size === undefined || size < 0) continue;
      styles.push(`${property}:${size}${unit.toLowerCase() || "px"}`);
    }

    const color = hexColor(attrs.background);
    if (color) styles.push(`background-color:${color}`);
    const padding = String(attrs.padding ?? "").trim();
    const ast = padding.startsWith("{") && expressions?.parse(padding);
    const sides = ast && expressions.evaluate(ast, {});
    for (const side of ["top", "right", "bottom", "left"]) {
      const size = sides?.[side];
      if (Number.isInteger(size) && size >= 0 && size <= 6) styles.push(`padding-${side}:var(--cgo-rich-space-${size})`);
    }
    return styles.concat(borderStyles);
  }

  function renderBorderStyles(value) {
    const raw = String(value ?? "").trim();
    const ast = raw.startsWith("{") && expressions?.parse(raw);
    const border = ast && expressions.evaluate(ast, {});
    if (!border || typeof border !== "object" || Array.isArray(border)) return [];
    const styles = [];
    if (typeof border.size === "number" && border.size >= 0) styles.push(`border-width:${border.size}px`);
    const color = hexColor(border.color);
    if (color) styles.push(`border-color:${color}`);
    return styles;
  }

  function renderIcon(node, renderContext) {
    const classes = ["cgo-rich-icon"];
    addEnumClass(classes, "cgo-rich-icon-size", node.attrs.size, ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"]);
    const foreground = dynamicColor(node.attrs.color, renderContext);
    addColorClass(classes, foreground.value);
    if (node.attrs.inline === true || normalizeAttributeValue(node.attrs.inline) === "true") {
      classes.push("cgo-rich-icon-inline");
    }

    const color = hexColor(foreground.value);
    const style = color ? styleAttribute([`color:${color}`]) : "";
    function icon(requested, visibility = "") {
      const name = normalizeAttributeValue(requested);
      const known = Object.hasOwn(ICONS, name) ? name : "file";
      return `<span class="${classes.join(" ")}" aria-hidden="true" data-icon="${known}"${style}${foreground.attribute}${visibility}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[known]}</svg></span>`;
    }
    function getNames(ast) {
      if (ast[0] === "literal" && typeof ast[1] === "string") return [ast[1]];
      return ast[0] === "choose" ? [...getNames(ast[2]), ...getNames(ast[3])] : [];
    }
    const ast = expressions?.parse(node.attrs.name);
    const names = ast?.[0] === "choose" && [...new Set(getNames(ast))];
    if (!names?.length) return icon(node.attrs.name);
    const initial = readDynamic(dynamicBinding(ast, renderContext), renderContext);
    return names.map((name) => {
      const binding = dynamicBinding(["binary", "===", ast, ["literal", name]], renderContext, "hidden");
      return icon(name, bindingAttribute(binding) + (initial === name ? "" : " hidden"));
    }).join("");
  }

  function getStateValues({ context, radioValues }, stateName) {
    const values = new Set([String(context.states[stateName].value)]);
    const options = radioValues.get(stateName);
    if (options?.size) return [...new Set([...values, ...options])];
    for (const collection of Object.values(context.collections || {})) {
      if (!Array.isArray(collection)) continue;
      for (const item of collection) {
        if (item && Object.hasOwn(item, "value")) values.add(String(item.value));
      }
    }
    return [...values].slice(0, 50);
  }

  function renderStateExpression(source, renderContext) {
    if (source.length > 512) return "";
    const input = source.trim();
    const countState = getChecklistCountState(input, renderContext.context);
    const checklist = countState && getChecklist(renderContext.context, countState);
    if (checklist) {
      return `<span data-cgo-rich-checklist-count="${escapeHtml(countState)}">${checklist.checked}</span>`;
    }
    const length = input.match(COLLECTION_LENGTH_PATTERN);
    if (length && Array.isArray(renderContext.context.collections[length[1]])) {
      return String(renderContext.context.collections[length[1]].length);
    }

    const expression = parseConditionalExpression(source);
    if (!expression) return "";
    const [stateName, otherState] = collectExpressionIdentifiers(expression);
    const state = renderContext.context.states[stateName];
    if (!state || otherState) return "";

    const escapedName = escapeHtml(stateName);
    if (typeof state.value === "number") {
      return expression.type === "identifier"
        ? `<span data-cgo-rich-state-text="${escapedName}">${state.value}</span>`
        : "";
    }
    if (typeof state.value !== "string") return "";

    return getStateValues(renderContext, stateName).map((stateValue) => {
      const result = evaluateExpression(expression, { [stateName]: stateValue });
      const rendered = renderContext.renderMarkdown(String(result ?? ""), { inline: true });
      const hidden = stateValue === state.value ? "" : " hidden";
      return `<span class="cgo-rich-expression-value" data-cgo-rich-state="${escapedName}" data-cgo-rich-value="${escapeHtml(stateValue)}"${hidden}>${rendered}</span>`;
    }).join("");
  }

  function dynamicBinding(ast, renderContext, target = "text", extra = {}) {
    return { ast, target, ...extra, locals: renderContext.locals };
  }

  function bindingAttribute(binding) {
    return ` data-cgo-rich-expression="${escapeHtml(JSON.stringify(binding))}"`;
  }

  function readDynamic(binding, renderContext) {
    return expressions?.evaluate(binding.ast, { ...renderContext.values, ...binding.locals });
  }

  function renderDynamicText(source, renderContext) {
    const ast = expressions?.parse(source);
    if (!ast) return "";
    const binding = dynamicBinding(ast, renderContext);
    const value = readDynamic(binding, renderContext);
    if (!["string", "boolean", "number"].includes(typeof value)) return "";
    return `<span${bindingAttribute(binding)}>${escapeHtml(value)}</span>`;
  }

  function renderCardText(value, renderContext, inline) {
    const codeRanges = getMarkdownCodeRanges(value);
    const expressions = [];
    let source = "";
    let cursor = 0;
    for (let index = value.indexOf("{"); index >= 0; index = value.indexOf("{", index + 1)) {
      if (isInsideRange(index, codeRanges)) continue;
      const end = findDirectiveEnd(value, index);
      if (end < 0) continue;
      const expression = value.slice(index + 1, end - 1);
      const html = renderStateExpression(expression, renderContext) || renderDynamicText(expression, renderContext);
      if (html) {
        source += value.slice(cursor, index) + `\uE112CGOCARDVALUE${expressions.length}\uE113`;
        expressions.push({ literal: value.slice(index, end), html });
        cursor = end;
      }
      index = end - 1;
    }
    source += value.slice(cursor);
    const rendered = renderContext.renderMarkdown(source, { inline });
    if (!expressions.length) return rendered;

    // Restore generated markup only in HTML text. A token in a Markdown link
    // destination or title must never be replaced by HTML inside an attribute.
    const token = /\uE112CGOCARDVALUE(\d+)\uE113/g;
    return rendered.replace(/<(?:[^<>"']|"[^"]*"|'[^']*')*>|\uE112CGOCARDVALUE(\d+)\uE113/g,
      (match, index) => index === undefined
        ? match.replace(token, (placeholder, id) => expressions[id] ? escapeHtml(expressions[id].literal) : placeholder)
        : expressions[index]?.html ?? match
    );
  }

  function collectControls(node, renderContext, radioValues) {
    if (node.tag === "radio-group") {
      const stateName = String(node.attrs.value || "").trim();
      radioValues = renderContext.radioValues.get(stateName) || new Set();
      renderContext.radioValues.set(stateName, radioValues);
    }
    if (node.tag === "radio" && radioValues) radioValues.add(String(node.attrs.value ?? ""));

    let previous;
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (["slider", "input", "textarea", "date-picker", "select"].includes(child.tag) && node.tag !== "label") {
        const label = previous?.tag === "label" ? previous : previous?.tag === "row"
          ? previous.children.find((item) => item.tag === "label")
          : null;
        if (label) {
          const id = `${renderContext.blockId}-slider-${renderContext.sliderLabels.size + 1}`;
          renderContext.sliderLabels.set(child, id);
          renderContext.labelIds.set(label, id);
        }
      }
      collectControls(child, renderContext, radioValues);
      previous = child;
    }
  }

  function boundControlLabel(node, renderContext, fallback) {
    const inputId = renderContext.sliderLabels.get(node);
    return inputId ? ` id="${inputId}"` : ` aria-label="${escapeHtml(node.attrs.label || fallback)}"`;
  }

  function modelInput(state, path = []) {
    const indices = path.length ? ` data-cgo-rich-model-path="${path.join(",")}"` : "";
    return ` data-cgo-rich-model-input="${escapeHtml(state)}"${indices}`;
  }

  function parseControlOptions(raw) {
    try {
      const options = JSON.parse(raw);
      return Array.isArray(options) && options.length <= 50 ? options : [];
    } catch (_) {
      return [];
    }
  }

  function renderFormControl(node, renderContext) {
    const source = String(node.attrs.value ?? "").trim();
    const reference = source.match(/^([a-zA-Z_$][\w$]*)((?:\s*\[\s*\d+\s*\])*)$/);
    if (!reference) return "";
    const name = reference[1];
    const path = [...reference[2].matchAll(/\d+/g)].map((match) => Number(match[0]));
    const value = path.reduce((item, index) => Array.isArray(item) && Object.hasOwn(item, index) ? item[index] : undefined,
      renderContext.context.states[name]?.value);
    if (typeof value !== "string") return "";
    const label = boundControlLabel(node, renderContext, source);
    const binding = modelInput(name, path);
    const placeholder = typeof node.attrs.placeholder === "string" ? ` placeholder="${escapeHtml(node.attrs.placeholder)}"` : "";
    if (node.tag === "textarea") {
      const rows = parseNumber(node.attrs.rows);
      return `<textarea class="cgo-rich-form-control" rows="${Number.isInteger(rows) && rows > 0 && rows <= 20 ? rows : 3}"${binding}${label}${placeholder}>\n${escapeHtml(value)}</textarea>`;
    }
    if (node.tag === "input" || node.tag === "date-picker") {
      const type = node.tag === "date-picker" ? "date" : normalizeAttributeValue(node.attrs.inputtype) === "number" ? "number" : "text";
      const size = normalizeAttributeValue(node.attrs.size) === "sm" ? " cgo-rich-text-size-sm" : "";
      return `<input type="${type}" class="cgo-rich-form-control${size}" value="${escapeHtml(value)}"${binding}${label}${placeholder}>`;
    }
    const options = parseControlOptions(node.attrs.options).filter((option) => typeof option?.label === "string" && typeof option.value === "string");
    if (!options.length) return "";
    if (node.tag === "select") {
      const items = options.map((option) => `<option value="${escapeHtml(option.value)}"${option.value === value ? " selected" : ""}>${escapeHtml(option.label)}</option>`);
      return `<select class="cgo-rich-form-control"${binding}${label}>${items.join("")}</select>`;
    }
    const disabled = expressions?.parse(node.attrs.disabled);
    const gate = disabled && dynamicBinding(disabled, renderContext, "disabled");
    const group = `${renderContext.blockId}-segments-${name}`;
    const items = options.map((option) => `<label class="cgo-rich-radio"><input type="radio" name="${escapeHtml(group)}" value="${escapeHtml(option.value)}"${binding}${option.value === value ? " checked" : ""}><span>${escapeHtml(option.label)}</span></label>`);
    return `<fieldset class="cgo-rich-segments"${label}${gate ? bindingAttribute(gate) : ""}${gate && readDynamic(gate, renderContext) ? " disabled" : ""}>${items.join("")}</fieldset>`;
  }

  function renderMathControl(node, renderContext) {
    const value = String(node.attrs.value ?? "").trim();
    if (!root.CGORichVisuals || !value) return "";
    const block = String(node.attrs.block) === "true";
    if (!value.startsWith("`") || !value.endsWith("`")) return root.CGORichVisuals.math(value, block);
    const placeholders = [];
    const source = value.slice(1, -1).replace(/\\\\/g, "\\").replace(/\$\{([^{}]+)\}/g, (literal, expression) => {
      const ast = expressions?.parse(expression);
      if (!ast) return literal;
      const binding = dynamicBinding(ast, renderContext);
      const initial = readDynamic(binding, renderContext);
      if (!["string", "number"].includes(typeof initial)) return literal;
      placeholders.push(`<mn${bindingAttribute(binding)}>${escapeHtml(initial)}</mn>`);
      return `\uE120${placeholders.length - 1}\uE121`;
    });
    return root.CGORichVisuals.math(source, block, placeholders);
  }

  function renderSlider(node, renderContext) {
    const stateName = String(node.attrs.value ?? "").trim();
    const state = renderContext.context.states[stateName];
    const bound = typeof state?.value === "number";
    const min = parseNumber(node.attrs.min) ?? 0;
    const max = Math.max(min, parseNumber(node.attrs.max) ?? 100);
    const step = parseNumber(node.attrs.step);
    const value = bound ? state.value : parseNumber(node.attrs.value);
    const valueAttr = value === undefined ? "" : ` value="${Math.min(max, Math.max(min, value))}"`;
    const inputId = renderContext.sliderLabels.get(node);
    const labelAttr = inputId
      ? ` id="${inputId}"`
      : ` aria-label="${escapeHtml(node.attrs.label || (bound ? stateName : "Slider"))}"`;
    const binding = bound ? ` data-cgo-rich-state-input="${escapeHtml(stateName)}"${modelInput(stateName)}` : "";
    const input = `<input type="range" class="cgo-rich-slider" min="${min}" max="${max}" step="${step > 0 ? step : 1}"${valueAttr}${labelAttr}${binding}`;
    const marks = parseControlOptions(node.attrs.marks).filter((mark) => typeof mark?.value === "number" && mark.value >= min && mark.value <= max);
    if (!marks.length || max === min) return `${input}>`;
    const id = `${renderContext.blockId}-marks-${++renderContext.sequence.marks}`;
    const ticks = marks.map((mark) => `<option value="${mark.value}">${typeof mark.label === "string" ? escapeHtml(mark.label) : ""}</option>`).join("");
    const labels = marks.map((mark) => typeof mark.label === "string"
      ? `<span style="left:${(mark.value - min) / (max - min) * 100}%">${escapeHtml(mark.label)}</span>` : "").join("");
    return `<div>${input} list="${id}"><datalist id="${id}">${ticks}</datalist><div class="cgo-rich-slider-marks" aria-hidden="true">${labels}</div></div>`;
  }

  function getChecklist(context, stateName) {
    const state = context.states[stateName];
    if (state?.initialChecks) {
      const initial = state.initialChecks;
      return { initial, total: initial.length, checked: initial.filter(Boolean).length };
    }
    const collection = state?.checklist;
    const items = context.collections[collection];
    return collection && Array.isArray(items) && items.every((item) => typeof item === "string")
      ? { collection, items, total: items.length, checked: 0 }
      : null;
  }

  function getChecklistCountState(expression, context) {
    const input = expression.trim();
    return input.match(CHECKLIST_COUNT_PATTERN)?.[1] || context.checklistAliases?.[input];
  }

  function renderCheckbox(node, renderContext) {
    const checked = String(node.attrs.checked ?? "").trim();
    const lineThrough = String(node.attrs.linethrough ?? "").trim();
    let style = "cgo-rich-checkbox";
    if (lineThrough === "true") style += " cgo-rich-checkbox-strike";
    else if (checked && lineThrough === checked) style += " cgo-rich-checkbox-strike-checked";
    const value = renderContext.context.states[checked]?.value;
    if (typeof value === "boolean") return `<label class="${style}"><input type="checkbox"${modelInput(checked)}${value ? " checked" : ""}><span>${renderChildren(node, renderContext)}</span></label>`;
    const match = checked.match(CHECKLIST_ITEM_PATTERN);
    const checklist = match && getChecklist(renderContext.context, match[1]);
    const index = Number(match?.[2]);
    const children = renderChildren(node, renderContext);
    if (!checklist || index >= checklist.total) return `<span class="cgo-rich-label">${children}</span>`;
    const initial = checklist.initial?.[index] ? " checked" : "";
    return `<label class="${style}"><input type="checkbox" autocomplete="off" data-cgo-rich-checklist-input="${escapeHtml(match[1])}" data-cgo-rich-checklist-index="${index}"${initial}><span>${children}</span></label>`;
  }

  function renderCondition(node, renderContext, parentTag) {
    let binding;
    try {
      binding = JSON.parse(decodeURIComponent(node.attrs.data));
    } catch (_) {
      return renderChildren(node, renderContext, parentTag);
    }
    const context = { ...renderContext, locals: { ...renderContext.locals, ...binding.locals } };
    const condition = dynamicBinding(binding.ast, context, "hidden");
    const constant = readDynamic(condition, { values: {} });
    if (constant !== undefined) return constant ? renderChildren(node, context, parentTag) : "";
    if (parentTag === "table") {
      const rowConditions = [...(context.rowConditions || []), condition];
      return renderChildren(node, { ...context, rowConditions }, parentTag);
    }
    const initial = readDynamic(condition, context);
    const attrs = bindingAttribute(condition) + (initial !== undefined && !initial ? " hidden" : "");
    const children = renderChildren(node, context, parentTag);
    const tag = INLINE_TEXT_PARENTS.has(parentTag) ? "span" : "div";
    return `<${tag} class="cgo-rich-conditional"${attrs}>${children}</${tag}>`;
  }

  function parseStateActions(handler, renderContext) {
    const body = handler.match(/^\(\s*\)\s*=>\s*([\s\S]+)$/)?.[1].trim();
    if (!body) return null;
    const statements = (body.startsWith("{") && body.endsWith("}") ? body.slice(1, -1) : body)
      .split(";").map((item) => item.trim()).filter(Boolean);
    if (!statements.length || statements.length > 8) return null;
    const actions = [];
    for (const statement of statements) {
      const match = statement.match(/^([a-zA-Z_$][\w$]*)\s*\(([\s\S]*)\)$/);
      if (!match) return null;
      const state = Object.entries(renderContext.context.states).find(([, candidate]) => candidate.setter === match[1] && typeof candidate.value === "number");
      const ast = expressions?.parse(match[2]);
      if (!state || !ast) return null;
      actions.push({ name: state[0], ast });
    }
    return actions;
  }

  function renderCardButton(node, renderContext) {
    const children = renderChildren(node, renderContext);
    const context = renderContext.context;
    const handler = String(node.attrs.onclick ?? "").trim();
    const match = handler.match(CHECKLIST_COPY_PATTERN)?.groups;
    const checklist = match && getChecklist(context, match.state);
    const literal = handler.match(LITERAL_COPY_PATTERN);
    const reset = handler.match(CHECKLIST_RESET_PATTERN);
    let action;
    if (checklist?.items && checklist.collection === match.collection) {
      const data = { state: match.state, items: checklist.items };
      for (const key of ["heading", "checked", "unchecked", "separator"]) {
        data[key] = decodeQuotedValue(match[key].slice(1, -1));
      }
      action = `data-cgo-rich-checklist-copy="${escapeHtml(JSON.stringify(data))}"`;
    } else if (literal) {
      const data = { text: decodeQuotedValue(literal[1].slice(1, -1)) };
      action = `data-cgo-rich-checklist-copy="${escapeHtml(JSON.stringify(data))}"`;
    } else if (reset) {
      const values = parseLiteralArray(reset[2]);
      const state = Object.entries(context.states).find(([, candidate]) => candidate.setter === reset[1])?.[0];
      const target = state && getChecklist(context, state);
      if (target && values?.length === target.total && values.every((value) => value === false)) {
        action = `data-cgo-rich-checklist-clear="${escapeHtml(state)}"`;
      }
    }
    if (!action) {
      const copy = handler.match(/^\(\s*\)\s*=>\s*GenUI\.copy\(([\s\S]*)\)$/);
      const ast = copy && expressions?.parse(copy[1]);
      if (ast && typeof readDynamic(dynamicBinding(ast, renderContext), renderContext) === "string") {
        action = `data-cgo-rich-model-copy="${escapeHtml(JSON.stringify(ast))}"`;
      } else {
        const actions = parseStateActions(handler, renderContext);
        if (actions) action = `data-cgo-rich-model-actions="${escapeHtml(JSON.stringify(actions))}"`;
      }
    }
    if (!action) return `<span>${children}</span>`;

    const gate = String(node.attrs.disabled ?? "").trim().match(CHECKLIST_GATE_PATTERN);
    const required = gate && getChecklist(context, gate[1]);
    const disabled = required ? required.checked < required.total : String(node.attrs.disabled) === "true";
    const binding = required ? ` data-cgo-rich-checklist-requires="${escapeHtml(gate[1])}" data-cgo-rich-checklist-total="${required.total}"` : "";
    const blockClass = String(node.attrs.block) === "true" ? " cgo-rich-copy-block" : "";
    return `<button type="button" class="cgo-rich-copy${blockClass}" ${action}${binding}${disabled ? " disabled" : ""}>${children}</button>`;
  }

  function renderChildren(node, renderContext, parentTag = node.tag) {
    return node.children.map((child) => {
      if (child.type === "svg") {
        const bindings = [];
        const conditionalMarkup = child.markup.replace(/<cgo-condition data="([^"]+)">|<\/cgo-condition>/g, (tag, data) => {
          if (!data) return "</g>";
          try {
            const condition = JSON.parse(decodeURIComponent(data));
            const binding = dynamicBinding(condition.ast, { ...renderContext, locals: { ...renderContext.locals, ...condition.locals } }, "opacity");
            const id = `${renderContext.blockId}-svg-${++renderContext.sequence.svg}`;
            bindings.push({ id, attrs: [binding] });
            return `<g id="${id}" opacity="${readDynamic(binding, renderContext) ? 1 : 0}">`;
          } catch (_) {
            return '<g opacity="0">';
          }
        });
        const markup = conditionalMarkup.replace(/<(?:rect|circle|line|text|ellipse)\b[^<>]*>/g, (tag) => {
          if (/\sid\s*=/.test(tag)) return tag;
          const attrs = [];
          const updated = tag.replace(/\s(x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height)=\{([^{}]+)\}/g, (whole, name, expression) => {
            const ast = expressions?.parse(expression);
            const binding = ast && dynamicBinding(ast, renderContext, name);
            const value = binding && readDynamic(binding, renderContext);
            if (typeof value !== "number") return whole;
            attrs.push(binding);
            return ` ${name}="${Math.max(["r", "rx", "ry", "width", "height"].includes(name) ? 0 : -Infinity, value)}"`;
          });
          if (!attrs.length) return updated;
          const id = `${renderContext.blockId}-svg-${++renderContext.sequence.svg}`;
          bindings.push({ id, attrs });
          return updated.replace(/^<\w+/, (name) => `${name} id="${id}"`);
        });
        const rendered = renderContext.renderMarkdown(markup, { inline: false });
        const update = bindings.length ? ` data-cgo-rich-svg-bindings="${escapeHtml(JSON.stringify(bindings))}"` : "";
        return rendered
          ? `<div class="cgo-rich-content cgo-rich-svg-content"${update}>${rendered}</div>`
          : "";
      }

      if (child.type === "text") {
        if (!child.value.trim()) return "";

        if (parentTag === "table-cell" && !renderContext.inCard) {
          const expression = child.value.trim().match(/^\{([\s\S]*)\}$/);
          const conditional = expression && renderStateExpression(expression[1], renderContext);
          if (conditional) return conditional;
        }

        const inline = INLINE_TEXT_PARENTS.has(parentTag);
        const rendered = renderContext.inCard
          ? renderCardText(child.value, renderContext, inline)
          : renderContext.renderMarkdown(child.value, { inline });
        if (!rendered) return "";
        return inline ? rendered : `<div class="cgo-rich-content">${rendered}</div>`;
      }
      return renderNode(child, renderContext, parentTag);
    }).join("");
  }

  function renderNode(node, renderContext, parentTag) {
    if (!node || node.type !== "element") return "";

    if (node.tag === "appblock") {
      const state = String(node.attrs.bind ?? "").match(/^\{\s*([a-zA-Z_$][\w$]*)\s*\}$/)?.[1];
      const value = renderContext.context.states[state]?.value;
      const binding = typeof value === "string" ? { name: state, value } : null;
      return root.CGORichVisuals?.appPreview(node.preview, node.attrs.title, binding) || "";
    }

    if (node.tag === "icon") return renderIcon(node, renderContext);
    if (node.tag === "spacer") return '<span class="cgo-rich-spacer" aria-hidden="true"></span>';
    if (node.tag === "slider") return renderSlider(node, renderContext);
    if (node.tag === "checkbox") return renderCheckbox(node, renderContext);
    if (node.tag === "button") return renderCardButton(node, renderContext);
    if (node.tag === "cgo-condition") return renderCondition(node, renderContext, parentTag);
    if (node.tag === "chart") return root.CGORichVisuals?.chart(node.attrs.content) || "";
    if (node.tag === "math") return renderMathControl(node, renderContext);
    if (["input", "textarea", "date-picker", "select", "segmented-control"].includes(node.tag)) return renderFormControl(node, renderContext);
    if (node.tag === "underline") return `<u>${renderChildren(node, renderContext)}</u>`;
    if (node.tag === "popover") return `<details class="cgo-rich-popover">${renderChildren(node, renderContext)}</details>`;
    if (node.tag === "popover-trigger") return `<summary class="cgo-rich-popover-trigger">${renderChildren(node, renderContext)}</summary>`;
    if (node.tag === "popover-content") return `<div class="cgo-rich-popover-content">${renderChildren(node, renderContext)}</div>`;
    if (node.tag === "label") {
      const inputId = renderContext.labelIds.get(node);
      const children = renderChildren(node, renderContext);
      return inputId || node.children.some((child) => child.tag === "slider")
        ? `<label class="cgo-rich-label"${inputId ? ` for="${inputId}"` : ""}>${children}</label>`
        : `<span class="cgo-rich-label">${children}</span>`;
    }
    if (node.tag === "divider") {
      const classes = ["cgo-rich-divider"];
      addColorClass(classes, node.attrs.color);
      return `<div class="${classes.join(" ")}" role="separator"></div>`;
    }

    if (node.tag === "radio-group") {
      const stateName = String(node.attrs.value || "").trim();
      const defaultValue = String(renderContext.context.states[stateName]?.value ?? "");
      const direction = normalizeAttributeValue(node.attrs.direction);
      const groupName = `${renderContext.blockId}-${stateName || "choice"}`;
      const childContext = {
        ...renderContext,
        radioGroup: { stateName, defaultValue, groupName },
      };
      const directionClass = direction === "row" ? "cgo-rich-direction-row" : "cgo-rich-direction-col";
      return `<div class="cgo-rich-radio-group ${directionClass}" role="radiogroup" data-cgo-rich-radio-group="${escapeHtml(stateName)}">${renderChildren(node, childContext)}</div>`;
    }

    if (node.tag === "radio") {
      const group = renderContext.radioGroup || {};
      const value = String(node.attrs.value ?? "");
      const checked = value === group.defaultValue ? " checked" : "";
      return `<label class="cgo-rich-radio"><input type="radio" name="${escapeHtml(group.groupName || renderContext.blockId)}" value="${escapeHtml(value)}" data-cgo-rich-state-input="${escapeHtml(group.stateName || "")}"${group.stateName ? modelInput(group.stateName) : ""}${checked}><span>${renderChildren(node, renderContext)}</span></label>`;
    }

    if (node.tag === "table") {
      return `<div class="cgo-rich-table-wrap"><table class="cgo-rich-table"><tbody>${renderChildren(node, renderContext)}</tbody></table></div>`;
    }

    if (node.tag === "table-row") {
      const tests = renderContext.rowConditions;
      const hidden = tests?.some((binding) => {
        const value = readDynamic(binding, renderContext);
        return value !== undefined && !value;
      });
      const attrs = tests ? bindingAttribute({ target: "hidden", tests }) + (hidden ? " hidden" : "") : "";
      return `<tr${attrs}>${renderChildren(node, { ...renderContext, rowConditions: null })}</tr>`;
    }

    if (node.tag === "table-cell") {
      const style = styleAttribute(renderBoxStyles({ width: node.attrs.width }, undefined, []));
      return `<td${node.attrs.align === "end" ? ' class="cgo-rich-cell-end"' : ""}${style}>${renderChildren(node, renderContext)}</td>`;
    }

    if (node.tag === "caption") {
      return `<div class="cgo-rich-caption"${textAlignment(node.attrs.textalign)}>${renderChildren(node, renderContext)}</div>`;
    }

    if (node.tag === "list") {
      const marker = normalizeAttributeValue(node.attrs.marker);
      const ordered = marker === "number";
      const classes = ["cgo-rich-list", ordered ? "cgo-rich-list-number" : "cgo-rich-list-bullet"];
      addEnumClass(classes, "cgo-rich-gap", node.attrs.gap, ["0", "1", "2", "3", "4", "5", "6"]);
      if (normalizeAttributeValue(node.attrs.connector) === "solid") {
        classes.push("cgo-rich-list-connector-solid");
      }
      return `<${ordered ? "ol" : "ul"} class="${classes.join(" ")}">${renderChildren(node, renderContext)}</${ordered ? "ol" : "ul"}>`;
    }

    if (node.tag === "list-item") {
      return `<li class="cgo-rich-list-item">${renderChildren(node, renderContext)}</li>`;
    }

    if (node.tag === "grid") {
      const classes = ["cgo-rich-grid"];
      addEnumClass(classes, "cgo-rich-grid-columns", node.attrs.columns, ["1", "2", "3", "4"]);
      addEnumClass(classes, "cgo-rich-gap", node.attrs.gap, ["0", "1", "2", "3", "4", "5", "6"]);
      return `<div class="${classes.join(" ")}">${renderChildren(node, renderContext)}</div>`;
    }

    if (node.tag === "grid-item") {
      return `<div class="cgo-rich-grid-item">${renderChildren(node, renderContext)}</div>`;
    }

    const classes = [`cgo-rich-${node.tag}`];
    const foreground = dynamicColor(node.attrs.color, renderContext);
    addColorClass(classes, foreground.value);
    const color = hexColor(foreground.value);
    const styles = color ? [`color:${color}`] : [];
    let binding = "";

    if (["box", "card", "col"].includes(node.tag)) {
      const border = normalizeAttributeValue(node.attrs.border);
      const borderStyles = renderBorderStyles(node.attrs.border);
      if (node.tag !== "box") classes.push("cgo-rich-box");
      if (node.tag === "card") {
        addEnumClass(classes, "cgo-rich-card-theme", node.attrs.theme, ["light"]);
        renderContext = { ...renderContext, inCard: true };
      }
      if (node.tag === "card" || border === true || border === "true" || border === "1" || borderStyles.length) {
        classes.push("cgo-rich-has-border");
      }
      addEnumClass(classes, "cgo-rich-radius", node.attrs.radius, ["sm", "md", "lg", "xl", "full"]);
      addEnumClass(classes, "cgo-rich-padding", node.attrs.padding, ["0", "1", "2", "3", "4", "5", "6"]);
      addEnumClass(classes, "cgo-rich-gap", node.attrs.gap, ["0", "1", "2", "3", "4", "5", "6"]);
      addEnumClass(classes, "cgo-rich-background", node.attrs.background, ["surface", "surface-secondary", "surface-tertiary", "success", "warning", "danger"]);
      addEnumClass(classes, "cgo-rich-align", node.attrs.align, ["start", "center", "end", "stretch"]);
      addEnumClass(classes, "cgo-rich-justify", node.attrs.justify, ["start", "center", "end", "between", "around"]);
      if (String(node.attrs.clip) === "true") classes.push("cgo-rich-clip");
      if (normalizeAttributeValue(node.attrs.flex) === "1") classes.push("cgo-rich-flex-1");
      else if (node.attrs.flex !== undefined) {
        const ast = expressions?.parse(node.attrs.flex);
        const flexBinding = ast && dynamicBinding(ast, renderContext, "flex");
        const value = flexBinding && readDynamic(flexBinding, renderContext);
        if (Number.isFinite(value) && value >= 0) styles.push(`flex:${value} 1 0px`);
        if (flexBinding && expressions.evaluate(ast, {}) === undefined) binding += bindingAttribute(flexBinding);
      }
      const progress = String(node.attrs.width ?? "").trim().match(CHECKLIST_PROGRESS_PATTERN);
      const state = progress && getChecklistCountState(progress[1], renderContext.context);
      const checklist = state && getChecklist(renderContext.context, state);
      let percent;
      if (checklist && (progress[2] ? checklist.collection === progress[2] : checklist.total === Number(progress[3]))) {
        binding = ` data-cgo-rich-checklist-progress="${escapeHtml(state)}" data-cgo-rich-checklist-total="${checklist.total}"`;
        percent = checklist.total ? checklist.checked / checklist.total * 100 : 0;
      }
      styles.push(...renderBoxStyles(node.attrs, percent, borderStyles));
    }

    if (node.tag === "row") {
      const gap = String(node.attrs.gap ?? "").match(/^(\d+(?:\.\d+)?)px$/);
      if (gap && Number(gap[1]) <= 100) styles.push(`gap:${Number(gap[1])}px`);
      addEnumClass(classes, "cgo-rich-gap", node.attrs.gap, ["0", "1", "2", "3", "4", "5", "6"]);
      addEnumClass(classes, "cgo-rich-align", node.attrs.align, ["start", "center", "end", "stretch"]);
      addEnumClass(classes, "cgo-rich-justify", node.attrs.justify, ["start", "center", "end", "between", "around"]);
    }

    if (node.tag === "text" || node.tag === "title") {
      addEnumClass(classes, "cgo-rich-text-size", node.attrs.size, ["xs", "sm", "md", "lg", "xl", "2xl"]);
      addEnumClass(classes, "cgo-rich-weight", node.attrs.weight, ["normal", "medium", "semibold", "bold"]);
      if ([true, "true"].includes(normalizeAttributeValue(node.attrs.tabularnums))) classes.push("cgo-rich-tabular-nums");
      if (String(node.attrs.preservewhitespace) === "true") classes.push("cgo-rich-preserve-whitespace");
      const align = normalizeAttributeValue(node.attrs.textalign);
      if (["left", "right", "center", "start", "end"].includes(align)) styles.push(`text-align:${align}`);
    }

    const inlineTag = node.tag === "text" || node.tag === "badge";
    return `<${inlineTag ? "span" : "div"} class="${classes.join(" ")}"${styleAttribute(styles)}${foreground.attribute}${binding}>${renderChildren(node, renderContext, node.tag)}</${inlineTag ? "span" : "div"}>`;
  }

  function renderBlock(ast, renderMarkdown, options = {}) {
    if (!ast || typeof renderMarkdown !== "function") return "";
    if (ast.type === "math") return root.CGORichVisuals?.math(ast.source, ast.display) || "";
    renderedBlockSequence += 1;
    const context = options.context || { states: Object.create(null), collections: Object.create(null) };
    const values = { ...context.collections };
    for (const [name, state] of Object.entries(context.states)) {
      if (state.value !== undefined) Object.defineProperty(values, name, { value: state.value, enumerable: true, configurable: true });
    }
    const derived = Object.entries(context.derived || {}).filter(([name]) => !Object.hasOwn(values, name));
    expressions?.updateDerived(values, derived);
    const renderContext = {
      renderMarkdown,
      context,
      values,
      sequence: { svg: 0, marks: 0 },
      blockId: `cgo-rich-${renderedBlockSequence}`,
      radioGroup: null,
      radioValues: new Map(),
      sliderLabels: new Map(),
      labelIds: new Map(),
      inCard: false,
    };
    collectControls(ast, renderContext);
    const html = renderNode(ast, renderContext);
    if (!html) return "";
    const model = ast.tag === "card" && expressions && Object.keys(values).length
      ? ` data-cgo-rich-model="${escapeHtml(JSON.stringify(values))}"${derived.length ? ` data-cgo-rich-derived="${escapeHtml(JSON.stringify(derived))}"` : ""}` : "";
    return ast.tag === "box" || ast.tag === "card"
      ? `<div class="cgo-rich-block" data-cgo-rich-block="${renderContext.blockId}"${model}>${html}</div>`
      : html;
  }

  function replaceBlockToken(html, token, rendered) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(<p>\\s*${escaped}\\s*</p>|${escaped})|<(?:[^<>"']|"[^"]*"|'[^']*')*>`, "g");
    return html.replace(pattern, (match, placeholder) => placeholder === undefined ? match : rendered);
  }

  root.CGORichMarkup = Object.freeze({
    extractBlocks,
    normalizeChatgptUiArtifacts,
    parseBlock,
    renderBlock,
    replaceBlockToken,
    stripUiControlSyntax,
  });
})();

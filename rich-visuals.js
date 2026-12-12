(() => {
  "use strict";

  const COLORS = ["#2563eb", "#d97706", "#059669", "#9333ea", "#be123c", "#0891b2"];
  const SYMBOLS = { int: "∫", sum: "∑", times: "×", cdot: "·", tau: "τ", pi: "π", alpha: "α", beta: "β", pm: "±", le: "≤", ge: "≥" };

  function escape(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  }

  const APP_LENGTH = /^(?:0|\d{1,3}(?:\.\d{1,2})?px|\d{1,2}%|100%)$/;
  const APP_COLOR = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
  const SHADOW = String.raw`(?:inset\s+)?(?:0|-?\d{1,3}px)\s+(?:0|-?\d{1,3}px)\s+\d{1,3}px\s+#[\da-f]{3,8}`;
  const APP_SHADOW = new RegExp(`^(?:none|${SHADOW}(?:\\s*,\\s*${SHADOW}){0,2})$`, "i");
  const APP_STYLE = {
    display: /^(?:block|flex|inline-block)$/,
    "align-items": /^(?:start|center|end|stretch)$/,
    "justify-content": /^(?:start|center|end|space-between)$/,
    "min-height": APP_LENGTH,
    height: APP_LENGTH,
    width: APP_LENGTH,
    "border-radius": APP_LENGTH,
    background: APP_COLOR,
    "background-color": APP_COLOR,
    color: APP_COLOR,
    border: /^\d{1,2}px solid #[\da-f]{3,8}$/i,
    "box-shadow": APP_SHADOW,
    position: /^(?:absolute|relative)$/,
    top: APP_LENGTH,
    left: APP_LENGTH,
    right: APP_LENGTH,
    bottom: APP_LENGTH,
    "text-align": /^(?:left|center|right|start|end)$/,
    "font-weight": /^(?:normal|bold|[1-9]00)$/,
    "letter-spacing": APP_LENGTH,
    font: /^(?:[1-5]\d|60)px system-ui$/,
  };

  function appStyle(raw, indicator) {
    const declarations = [];
    for (const part of raw.split(";")) {
      const declaration = part.match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/);
      if (!declaration) continue;
      const [, name, value] = declaration;
      if (!Object.hasOwn(APP_STYLE, name) || !APP_STYLE[name].test(value)) continue;
      if (indicator && ["background", "background-color"].includes(name)) continue;
      if (indicator?.shadow && name === "box-shadow") continue;
      declarations.push(`${name}:${value}`);
    }
    if (indicator) {
      declarations.push(`--cgo-indicator-on:${indicator.on}`, `--cgo-indicator-off:${indicator.off}`);
      if (indicator.shadow) declarations.push(`--cgo-indicator-shadow-on:${indicator.shadow[0]}`, `--cgo-indicator-shadow-off:${indicator.shadow[1]}`);
    }
    return declarations.length ? ` style="${escape(declarations.join(";"))}"` : "";
  }

  const APP_ID = String.raw`[a-zA-Z_$][\w$]*`;
  const APP_STRING = String.raw`(?:"[^"\\\r\n]*"|'[^'\\\r\n]*')`;

  // Recognize the complete indicator shape. Only a bounded declarative rule and
  // two style presets are produced. Unrecognized scripts preserve the static preview.
  const INDICATOR_SCRIPT = new RegExp([
    String.raw`^\s*const\s+(?<indicator>${APP_ID})\s*=\s*document\.getElementById\(\s*(?<element>${APP_STRING})\s*\)\s*;`,
    String.raw`const\s+(?<start>${APP_ID})\s*=\s*performance\.now\(\s*\)\s*;`,
    String.raw`let\s+(?<mode>${APP_ID})\s*=\s*${APP_STRING}\s*,\s*(?<epoch>${APP_ID})\s*=\s*\k<start>\s*;`,
    String.raw`globalThis\.__effect\?\.\(\s*\(\s*\)\s*=>\s*\{\s*\k<mode>\s*=\s*globalThis\.__bindings\?\.(?<state>${APP_ID})\s*\?\?\s*${APP_STRING}\s*;`,
    String.raw`\k<epoch>\s*=\s*performance\.now\(\s*\)\s*;\s*\}\s*\)\s*;`,
    String.raw`function\s+(?<render>${APP_ID})\s*\(\s*(?<now>${APP_ID})\s*\)\s*\{`,
    String.raw`const\s+(?<elapsed>${APP_ID})\s*=\s*\k<now>\s*-\s*\k<epoch>(?<clocks>(?:\s*,\s*${APP_ID}\s*=\s*${APP_ID}\s*%\s*\d+)*)\s*;`,
    String.raw`const\s+(?<active>${APP_ID})\s*=\s*(?<condition>[^;]+);`,
    String.raw`\k<indicator>\.style\.background(?:Color)?\s*=\s*\k<active>\s*\?\s*(?<on>${APP_STRING})\s*:\s*(?<off>${APP_STRING})\s*;`,
    String.raw`(?:\k<indicator>\.style\.boxShadow\s*=\s*\k<active>\s*\?\s*(?<onShadow>${APP_STRING})\s*:\s*(?<offShadow>${APP_STRING})\s*;\s*)?requestAnimationFrame\(\s*\k<render>\s*\)\s*;`,
    String.raw`\}\s*requestAnimationFrame\(\s*\k<render>\s*\)\s*;\s*$`,
  ].join("\\s*"));

  function indicatorRule(ast, mode, clocks) {
    function periods(node) {
      if (node[0] === "name") return clocks.get(node[1]);
      if (node[0] !== "binary" || node[1] !== "%") return undefined;
      const base = periods(node[2]);
      const [kind, period] = node[3];
      if (base && kind === "literal" && Number.isInteger(period) && period >= 16 && period <= 60000) return [...base, period];
    }
    if (ast[0] === "literal" && typeof ast[1] === "boolean") return ["constant", ast[1]];
    if (ast[0] === "unary" && ast[1] === "!") {
      const rule = indicatorRule(ast[2], mode, clocks);
      return rule && ["not", rule];
    }
    if (ast[0] !== "binary") return null;
    const [, operator, lhs, rhs] = ast;
    if (["&&", "||"].includes(operator)) {
      const left = indicatorRule(lhs, mode, clocks);
      const right = indicatorRule(rhs, mode, clocks);
      return left && right && [operator === "&&" ? "and" : "or", left, right];
    }
    if (["===", "!=="].includes(operator)) {
      const [name, value] = lhs[0] === "name" ? [lhs, rhs] : [rhs, lhs];
      if (name[0] !== "name" || name[1] !== mode || value[0] !== "literal" || typeof value[1] !== "string") return null;
      const rule = ["state", value[1]];
      return operator === "===" ? rule : ["not", rule];
    }
    if (operator === "<" && rhs[0] === "literal" && Number.isInteger(rhs[1]) && rhs[1] <= 60000) {
      const clock = periods(lhs);
      if (clock) return ["before", clock, rhs[1]];
    }
    return null;
  }

  function compileIndicator(script, binding) {
    const api = globalThis.CGORichExpressions;
    if (!api || !binding || script.length > 8000) return null;
    const match = script.match(INDICATOR_SCRIPT)?.groups;
    if (!match || match.state !== binding.name) return null;
    const clocks = new Map([[match.elapsed, []]]);
    for (const [, name, base, value] of match.clocks.matchAll(new RegExp(String.raw`,\s*(${APP_ID})\s*=\s*(${APP_ID})\s*%\s*(\d+)`, "g"))) {
      const period = Number(value);
      if (clocks.has(name) || !clocks.has(base) || period < 16 || period > 60000 || clocks.size >= 8) return null;
      clocks.set(name, [...clocks.get(base), period]);
    }
    const ast = api.parse(match.condition);
    const rule = ast && indicatorRule(ast, match.mode, clocks);
    const on = match.on.slice(1, -1);
    const off = match.off.slice(1, -1);
    const shadow = match.onShadow ? [match.onShadow.slice(1, -1), match.offShadow.slice(1, -1)] : null;
    if (!rule || !APP_COLOR.test(on) || !APP_COLOR.test(off) || shadow?.some((value) => !APP_SHADOW.test(value))) return null;
    return { id: match.element.slice(1, -1), state: binding.name, rule, on, off, shadow };
  }

  function appPreview(source, title, binding) {
    // Rebuild only the small set of layout elements. The original attributes,
    // scripts, and stylesheets never enter the rendered document.
    const scripts = [];
    const markup = source.replace(/<!--[^]*?(?:-->|$)|<(script|style)(?=[\s>])((?:[^<>"']|"[^"]*"|'[^']*')*)>([^]*?)(?:<\/\1\s*>|$)/gi, (_whole, tag, attrs, body) => {
      if (tag?.toLowerCase() === "script") scripts.push(attrs.trim() ? "" : body);
      return "";
    });
    const indicator = scripts.length === 1 && compileIndicator(scripts[0], binding);
    const tags = /<(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
    const stack = [];
    let output = "";
    let cursor = 0;
    let usedIndicator = false;
    for (const match of markup.matchAll(tags)) {
      output += escape(markup.slice(cursor, match.index));
      cursor = match.index + match[0].length;
      const tag = match[0].match(/^<(\/?)(div|span)(?=[\s/>])/i);
      if (!tag) continue;
      const name = tag[2].toLowerCase();
      if (tag[1]) {
        if (stack.at(-1) === name) output += `</${stack.pop()}>`;
        continue;
      }
      const attrs = Object.create(null);
      for (const [, attr, doubleQuoted, singleQuoted] of match[0].slice(tag[0].length, -1).matchAll(/([a-z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|[^\s>]+))?/gi)) {
        if (doubleQuoted !== undefined || singleQuoted !== undefined) attrs[attr.toLowerCase()] = doubleQuoted ?? singleQuoted;
      }
      const animated = indicator && !usedIndicator && attrs.id === indicator.id ? indicator : null;
      let data = "";
      if (animated) {
        usedIndicator = true;
        const spec = { state: indicator.state, rule: indicator.rule };
        const initial = globalThis.CGORichExpressions.readIndicator(indicator.rule, binding.value, 0);
        data = ` class="cgo-rich-app-indicator" data-cgo-app-indicator="${escape(JSON.stringify(spec))}"${initial.on ? " data-cgo-indicator-on" : ""}`;
      }
      output += `<${name}${data}${appStyle(attrs.style || "", animated)}>`;
      stack.push(name);
    }
    output += escape(markup.slice(cursor));
    while (stack.length) output += `</${stack.pop()}>`;
    const label = title ? ` role="group" aria-label="${escape(title)}"` : "";
    return `<div class="cgo-rich-app-preview"${label}>${output.trim() || escape(title || "")}</div>`;
  }

  function math(source, block, placeholders = []) {
    const input = String(source).slice(0, 1500);
    const tokens = input.match(/\uE120\d+\uE121|\\(?:[a-zA-Z]+|.)|\d+(?:\.\d+)?|[^\s]/gu) || [];
    let cursor = 0;
    function group() {
      let output = "";
      while (cursor < tokens.length && tokens[cursor] !== "}") {
        const base = atom();
        let sub = "";
        let sup = "";
        while (["_", "^"].includes(tokens[cursor])) {
          const marker = tokens[cursor++];
          if (marker === "_") sub = atom();
          else sup = atom();
        }
        output += sub && sup ? `<msubsup>${base}${sub}${sup}</msubsup>`
          : sub ? `<msub>${base}${sub}</msub>` : sup ? `<msup>${base}${sup}</msup>` : base;
      }
      return output;
    }
    function atom() {
      const token = tokens[cursor++] || "";
      if (token === "{") {
        const children = group();
        if (tokens[cursor] === "}") cursor += 1;
        return `<mrow>${children}</mrow>`;
      }
      if (token === "\\mathrm" && tokens[cursor] === "{") {
        cursor += 1;
        const start = cursor;
        while (cursor < tokens.length && tokens[cursor] !== "}") cursor += 1;
        return `<mtext>${escape(tokens.slice(start, cursor++).join(""))}</mtext>`;
      }
      if (token === "\\frac") return `<mfrac>${atom()}${atom()}</mfrac>`;
      if (token === "\\sqrt") return `<msqrt>${atom()}</msqrt>`;
      if (token === "\\," || token === "\\ ") return '<mspace width="0.167em"></mspace>';
      const symbol = token.startsWith("\\") && Object.hasOwn(SYMBOLS, token.slice(1)) ? SYMBOLS[token.slice(1)] : token;
      if (token.startsWith("\uE120")) return placeholders[Number(token.slice(1, -1))] || "<mrow></mrow>";
      const tag = /^\d/.test(symbol) ? "mn" : /^[\p{L}]$/u.test(symbol) ? "mi" : symbol.startsWith("\\") ? "mtext" : "mo";
      return `<${tag}>${escape(symbol)}</${tag}>`;
    }
    const parsed = tokens.length <= 250 ? group() : "";
    const rendered = cursor === tokens.length ? parsed : `<mtext>${escape(input)}</mtext>`;
    return `<math class="cgo-rich-math"${block ? ' display="block"' : ""}><mrow>${rendered}</mrow></math>`;
  }

  function chart(raw) {
    let spec;
    try {
      spec = JSON.parse(raw);
    } catch (_) {
      return "";
    }
    if (!spec || !["line", "bar", "pie"].includes(spec.chartType) || !Array.isArray(spec.data) || !spec.data.length || spec.data.length > 80) return "";
    const pie = spec.chartType === "pie";
    const key = pie ? spec.nameKey : spec.xKey;
    const series = pie ? [{ dataKey: spec.valueKey }] : spec.series;
    if (typeof key !== "string" || !Array.isArray(series) || !series.length || series.length > COLORS.length ||
        !series.every((item) => item && typeof item.dataKey === "string")) return "";
    const points = [];
    for (const row of spec.data) {
      if (!row || typeof row !== "object" || !Object.hasOwn(row, key)) return "";
      const label = row[key];
      if (typeof label !== "string" && typeof label !== "number") return "";
      const numbers = series.map(({ dataKey }) => Object.hasOwn(row, dataKey) ? row[dataKey] : null);
      if (numbers.some((number) => typeof number !== "number" || !Number.isFinite(number) || Math.abs(number) > 1e12 || (pie && number < 0))) return "";
      points.push({ label: String(label).slice(0, 100), numbers });
    }
    const seriesNames = series.map((item) => (typeof item.label === "string" ? item.label : item.dataKey).slice(0, 100));
    const plot = pie ? piePlot(points) : axisPlot(points, series, spec.chartType);
    const legend = (pie ? points.map((point) => point.label) : seriesNames).map((name, index) => `<li><span style="background-color:${COLORS[index % COLORS.length]}"></span>${escape(name)}</li>`).join("");
    const rows = points.map((row) => `<tr><th scope="row">${escape(row.label)}</th>${row.numbers.map((number, index) => {
      const suffix = series[index].valueSuffix;
      return `<td>${number}${typeof suffix === "string" ? escape(suffix.slice(0, 30)) : ""}</td>`;
    }).join("")}</tr>`);
    return `<figure class="cgo-rich-chart" data-chart-type="${spec.chartType}"><svg viewBox="0 0 420 ${pie ? 184 : 226}" aria-hidden="true">${plot}</svg><ul class="cgo-rich-chart-legend">${legend}</ul><details><summary>Data</summary><table class="cgo-rich-table"><thead><tr><th scope="col">${escape(key)}</th>${seriesNames.map((name) => `<th scope="col">${escape(name)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></details></figure>`;
  }

  function piePlot(points) {
    const total = points.reduce((sum, point) => sum + point.numbers[0], 0);
    const radius = 78;
    const cx = 210;
    const cy = 90;
    let start = -Math.PI / 2;
    return points.map((point, index) => {
      const fraction = total ? point.numbers[0] / total : 0;
      if (!fraction) return "";
      const color = COLORS[index % COLORS.length];
      if (fraction === 1) return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${color}"/>`;
      const end = start + fraction * 2 * Math.PI;
      const at = (angle) => `${cx + radius * Math.cos(angle)},${cy + radius * Math.sin(angle)}`;
      const path = `<path d="M${cx},${cy} L${at(start)} A${radius},${radius} 0 ${fraction > 0.5 ? 1 : 0} 1 ${at(end)} Z" fill="${color}"/>`;
      start = end;
      return path;
    }).join("");
  }

  function axisPlot(points, series, type) {
    const values = points.flatMap((point) => point.numbers);
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const span = max - min || 1;
    const groupWidth = 356 / points.length;
    const x = (index) => 44 + (index + 0.5) * groupWidth;
    const y = (value) => 188 - 164 * (value - min) / span;
    let output = "";
    for (let index = 0; index <= 4; index += 1) {
      const value = min + span * index / 4;
      output += `<path d="M44,${y(value)}H400" stroke="currentColor" opacity=".18"/><text x="38" y="${y(value) + 3}" text-anchor="end">${Number(value.toPrecision(4))}</text>`;
    }
    points.forEach((point, index) => {
      if (index % Math.ceil(points.length / 8) === 0) output += `<text x="${x(index)}" y="208" text-anchor="middle">${escape(point.label.slice(0, 14))}</text>`;
    });
    series.forEach((_item, index) => {
      const color = COLORS[index];
      if (type === "line") {
        const coordinates = points.map((point, pointIndex) => `${x(pointIndex)},${y(point.numbers[index])}`).join(" ");
        output += `<polyline points="${coordinates}" stroke="${color}" stroke-width="2.5" fill="none"/>`;
        points.forEach((point, pointIndex) => { output += `<circle cx="${x(pointIndex)}" cy="${y(point.numbers[index])}" r="3" fill="${color}"/>`; });
      } else {
        const width = groupWidth * 0.72 / series.length;
        points.forEach((point, pointIndex) => {
          const height = Math.abs(y(0) - y(point.numbers[index]));
          output += `<rect x="${x(pointIndex) + width * (index - series.length / 2)}" y="${Math.min(y(0), y(point.numbers[index]))}" width="${width}" height="${height}" fill="${color}"/>`;
        });
      }
    });
    return output;
  }

  globalThis.CGORichVisuals = Object.freeze({ math, chart, appPreview });
})();

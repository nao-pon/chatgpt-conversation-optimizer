(() => {
  "use strict";

  const COLORS = ["#2563eb", "#d97706", "#059669", "#9333ea", "#be123c", "#0891b2"];
  const SYMBOLS = { int: "∫", sum: "∑", times: "×", cdot: "·", tau: "τ", pi: "π", alpha: "α", beta: "β", pm: "±", le: "≤", ge: "≥" };

  function escape(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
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

  globalThis.CGORichVisuals = Object.freeze({ math, chart });
})();

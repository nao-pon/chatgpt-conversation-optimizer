(() => {
  "use strict";

  const UNARY = new Set(["!", "+", "-"]);
  const PRECEDENCE = { "||": 1, "&&": 2, "===": 3, "!==": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
  const MAX_TEXT_LENGTH = 100000;

  function parse(source) {
    const input = String(source || "").trim();
    if (!input || input.length > 1500) return null;
    const lexer = /\s*(?:(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+)|([a-z_$][\w$]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(`(?:\\.|[^`\\])*`)|(===|!==|&&|\|\||=>|<=|>=|\.\.\.|[!+*/%<>.?():,{}\[\]-]))/iy;
    const tokens = [];
    while (lexer.lastIndex < input.length) {
      const match = lexer.exec(input);
      if (!match || tokens.length >= 150) return null;
      const [, number, name, quoted, template, symbol] = match;
      tokens.push(number ? { number: Number(number) } : name ? { name } : quoted ? { quoted } : template ? { template } : { symbol });
    }

    let cursor = 0;
    function take(symbol) {
      if (tokens[cursor]?.symbol !== symbol) return false;
      cursor += 1;
      return true;
    }
    function expect(symbol) {
      if (!take(symbol)) throw new Error("Unexpected expression token");
    }
    function list(end, read) {
      const entries = [];
      while (!take(end)) {
        entries.push(read());
        if (!take(",")) {
          expect(end);
          break;
        }
      }
      return entries;
    }
    function primary() {
      if (take("(")) {
        const [first, comma, second, close, arrow] = tokens.slice(cursor, cursor + 5);
        if (first?.name && comma?.symbol === "," && second?.name && close?.symbol === ")" && arrow?.symbol === "=>") {
          cursor += 5;
          return ["indexed-predicate", first.name, second.name, expression()];
        }
        const value = expression();
        expect(")");
        return value;
      }
      if (take("[")) return ["array", list("]", expression)];
      if (take("{")) {
        return ["object", list("}", () => {
          if (take("...")) return [null, expression()];
          const key = tokens[cursor++]?.name;
          if (!key) throw new Error("Invalid field name");
          expect(":");
          return [key, expression()];
        })];
      }
      const token = tokens[cursor++];
      if (token?.number !== undefined && Number.isFinite(token.number)) return ["literal", token.number];
      if (token?.quoted) return ["literal", unquote(token.quoted)];
      if (token?.template) {
        const parts = token.template.slice(1, -1).split(/(?<!\\)\$\{([^{}]*)\}/g);
        return ["template", parts.map((part, index) => {
          if (index % 2 === 0) return ["literal", part];
          const parsed = parse(part);
          if (!parsed) throw new Error("Invalid template expression");
          return parsed;
        })];
      }
      if (token?.name === "true") return ["literal", true];
      if (token?.name === "false") return ["literal", false];
      if (token?.name === "null") return ["literal", null];
      if (token?.name === "Number" && take("(")) {
        const value = expression();
        expect(")");
        return ["number", value];
      }
      if (token?.name) return ["name", token.name];
      throw new Error("Expected value");
    }

    function operand() {
      const operator = tokens[cursor]?.symbol;
      if (UNARY.has(operator)) {
        cursor += 1;
        return ["unary", operator, operand()];
      }
      let value = primary();
      while (true) {
        if (take(".")) {
          const name = tokens[cursor++]?.name;
          if (!name) throw new Error("Expected property");
          value = take("(") ? ["call", name, value, list(")", expression)] : ["field", name, value];
        } else if (take("[")) {
          const key = expression();
          expect("]");
          value = ["index", key, value];
        } else {
          return value;
        }
      }
    }

    function expression(minimum = 0) {
      let left = operand();
      while ((PRECEDENCE[tokens[cursor]?.symbol] || 0) > minimum) {
        const operator = tokens[cursor++].symbol;
        left = ["binary", operator, left, expression(PRECEDENCE[operator])];
      }
      if (minimum === 0 && left[0] === "name" && take("=>")) return ["predicate", left[1], expression()];
      if (minimum === 0 && take("?")) {
        const yes = expression();
        expect(":");
        return ["choose", left, yes, expression()];
      }
      return left;
    }

    try {
      const result = expression();
      return cursor === tokens.length ? result : null;
    } catch (_) {
      return null;
    }
  }

  function unquote(value) {
    return value.slice(1, -1).replace(/\\([\\"'nrt])/g, (_whole, character) => ({ n: "\n", r: "\r", t: "\t" })[character] ?? character);
  }

  function evaluate(ast, values) {
    let budget = 16000;
    function joinText(parts, separator) {
      const length = parts.reduce((total, part) => total + part.length, Math.max(0, parts.length - 1) * separator.length);
      if (length > MAX_TEXT_LENGTH) throw new Error("Expression text limit exceeded");
      return parts.join(separator);
    }
    function read(node, scope) {
      if (--budget <= 0) throw new Error("Expression limit exceeded");
      const [kind, a, b, c] = node;
      if (kind === "literal") return a;
      if (kind === "name") {
        if (!Object.hasOwn(scope, a)) throw new Error("Unknown value");
        return scope[a];
      }
      if (kind === "field" || kind === "index") {
        const value = read(b, scope);
        const key = kind === "field" ? a : read(a, scope);
        if (value == null || (typeof key !== "string" && !Number.isSafeInteger(key)) || !Object.hasOwn(Object(value), key)) throw new Error("Unknown property");
        return value[key];
      }
      if (kind === "number") {
        const value = read(a, scope);
        if (typeof value !== "number" && typeof value !== "string") throw new Error("Expected numeric value");
        return Number(value);
      }
      if (kind === "template") return joinText(a.map((part) => String(read(part, scope))), "");
      if (kind === "array") return a.map((item) => read(item, scope));
      if (kind === "choose") return read(read(a, scope) ? b : c, scope);
      if (kind === "object") {
        const result = Object.create(null);
        for (const [key, value] of a) {
          const item = read(value, scope);
          if (key !== null) result[key] = item;
          else if (item && typeof item === "object" && !Array.isArray(item)) Object.assign(result, item);
          else throw new Error("Invalid object spread");
        }
        return result;
      }
      if (kind === "unary") {
        const value = read(b, scope);
        if (a === "!") return !value;
        if (typeof value !== "number") throw new Error("Expected number");
        return a === "-" ? -value : value;
      }
      if (kind === "binary") {
        const left = read(b, scope);
        if (a === "&&") return left && read(c, scope);
        if (a === "||") return left || read(c, scope);
        const right = read(c, scope);
        if (a === "===") return left === right;
        if (a === "!==") return left !== right;
        if (a === "+" && (typeof left === "string" || typeof right === "string") &&
            [left, right].every((value) => ["string", "number", "boolean"].includes(typeof value))) return joinText([String(left), String(right)], "");
        if (typeof left !== "number" || typeof right !== "number") throw new Error("Expected numbers");
        if (a === "+") return left + right;
        if (a === "-") return left - right;
        if (a === "*") return left * right;
        if (a === "/") return left / right;
        if (a === "%") return left % right;
        if (a === "<") return left < right;
        if (a === "<=") return left <= right;
        if (a === ">") return left > right;
        if (a === ">=") return left >= right;
      }
      if (kind === "call") {
        if (b[0] === "name" && b[1] === "Math" && ["ceil", "floor", "round", "abs", "min", "max"].includes(a)) {
          const args = c.map((argument) => read(argument, scope));
          if (!args.length || !args.every(Number.isFinite)) throw new Error("Expected finite numbers");
          if (!["min", "max"].includes(a) && args.length !== 1) throw new Error("Expected one number");
          return Math[a](...args);
        }
        if (b[0] === "name" && b[1] === "Array" && a === "from" && c.length === 2 && c[1][0] === "indexed-predicate") {
          const length = read(c[0], scope)?.length;
          if (!Number.isInteger(length) || length < 0 || length > 256) throw new Error("Invalid array length");
          const [, item, index, body] = c[1];
          return Array.from({ length }, (_, i) => read(body, { ...scope, [item]: undefined, [index]: i }));
        }
        if (a === "stringify" && b[0] === "name" && b[1] === "JSON" && c.length === 3 && read(c[1], scope) === null) {
          const spaces = read(c[2], scope);
          if (!Number.isInteger(spaces) || spaces < 0 || spaces > 4) throw new Error("Invalid indentation");
          return JSON.stringify(read(c[0], scope), null, spaces);
        }
        const target = read(b, scope);
        if (a === "includes" && Array.isArray(target) && target.length <= 256 && c.length === 1) {
          return target.includes(read(c[0], scope));
        }
        if (a === "toUpperCase" && typeof target === "string" && !c.length) return target.toUpperCase();
        if (a === "toLocaleString" && Number.isFinite(target) && !c.length) return target.toLocaleString();
        if (a === "toFixed" && typeof target === "number" && c.length === 1) {
          const digits = read(c[0], scope);
          if (Number.isInteger(digits) && digits >= 0 && digits <= 10) return target.toFixed(digits);
        }
        if (a === "filter" && Array.isArray(target) && target.length <= 100 && c.length === 1 && c[0][0] === "predicate") {
          const [, name, condition] = c[0];
          return target.filter((item) => read(condition, { ...scope, [name]: item }));
        }
        if (a === "map" && Array.isArray(target) && target.length <= 100 && c.length === 1) {
          const [kind, name, indexOrBody, indexedBody] = c[0];
          if (kind === "predicate") return target.map((item) => read(indexOrBody, { ...scope, [name]: item }));
          if (kind === "indexed-predicate") return target.map((item, index) => read(indexedBody, { ...scope, [name]: item, [indexOrBody]: index }));
        }
        if (a === "join" && Array.isArray(target) && target.length <= 100 && c.length === 1 &&
            target.every((value) => ["string", "number", "boolean"].includes(typeof value))) {
          const separator = read(c[0], scope);
          if (typeof separator === "string") return joinText(target.map(String), separator);
        }
      }
      throw new Error("Unsupported expression");
    }

    try {
      const result = read(ast, values);
      return typeof result === "number" && !Number.isFinite(result) ? undefined : result;
    } catch (_) {
      return undefined;
    }
  }

  function updateDerived(values, derived) {
    for (const [name] of derived) delete values[name];
    for (const [name, ast] of derived) {
      const value = evaluate(ast, values);
      if (["string", "number", "boolean"].includes(typeof value)) {
        Object.defineProperty(values, name, { value, configurable: true, enumerable: true, writable: true });
      }
    }
  }

  function readIndicator(rule, state, elapsed) {
    const [kind, left, right] = rule;
    if (kind === "constant") return { on: left, wait: Infinity };
    if (kind === "state") return { on: state === left, wait: Infinity };
    if (kind === "not") {
      const current = readIndicator(left, state, elapsed);
      return { on: !current.on, wait: current.wait };
    }
    if (kind === "before") {
      let time = elapsed;
      let wait = Infinity;
      for (const period of left) {
        time %= period;
        wait = Math.min(wait, period - time);
      }
      if (right <= 0) return { on: false, wait: Infinity };
      if (left.some((period) => right >= period)) return { on: true, wait: Infinity };
      const on = time < right;
      return { on, wait: on ? Math.min(wait, right - time) : wait };
    }
    const first = readIndicator(left, state, elapsed);
    if (kind === "and" ? !first.on : first.on) return first;
    const second = readIndicator(right, state, elapsed);
    return { on: second.on, wait: Math.min(first.wait, second.wait) };
  }

  globalThis.CGORichExpressions = Object.freeze({ parse, evaluate, updateDerived, readIndicator });
})();

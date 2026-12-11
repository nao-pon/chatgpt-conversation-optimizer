(() => {
  "use strict";

  const UNARY = new Set(["!", "+", "-"]);
  const PRECEDENCE = { "||": 1, "&&": 2, "===": 3, "!==": 3, "+": 4, "-": 4, "*": 5, "/": 5 };

  function parse(source) {
    const input = String(source || "").trim();
    if (!input || input.length > 1500) return null;
    const lexer = /\s*(?:(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+)|([a-z_$][\w$]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(`(?:\\.|[^`\\])*`)|(===|!==|&&|\|\||=>|\.\.\.|[!+*/.?():,{}\[\]-]))/iy;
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
      while (take(".")) {
        const name = tokens[cursor++]?.name;
        if (!name) throw new Error("Expected property");
        value = take("(") ? ["call", name, value, list(")", expression)] : ["field", name, value];
      }
      return value;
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
    function read(node, scope) {
      if (--budget <= 0) throw new Error("Expression limit exceeded");
      const [kind, a, b, c] = node;
      if (kind === "literal") return a;
      if (kind === "name") {
        if (!Object.hasOwn(scope, a)) throw new Error("Unknown value");
        return scope[a];
      }
      if (kind === "field") {
        const value = read(b, scope);
        if (value == null || !Object.hasOwn(Object(value), a)) throw new Error("Unknown property");
        return value[a];
      }
      if (kind === "template") return a.map((part) => String(read(part, scope))).join("");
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
        if (typeof left !== "number" || typeof right !== "number") throw new Error("Expected numbers");
        if (a === "+") return left + right;
        if (a === "-") return left - right;
        if (a === "*") return left * right;
        if (a === "/") return left / right;
      }
      if (kind === "call") {
        if (a === "stringify" && b[0] === "name" && b[1] === "JSON" && c.length === 3 && read(c[1], scope) === null) {
          const spaces = read(c[2], scope);
          if (!Number.isInteger(spaces) || spaces < 0 || spaces > 4) throw new Error("Invalid indentation");
          return JSON.stringify(read(c[0], scope), null, spaces);
        }
        const target = read(b, scope);
        if (a === "toFixed" && typeof target === "number" && c.length === 1) {
          const digits = read(c[0], scope);
          if (Number.isInteger(digits) && digits >= 0 && digits <= 10) return target.toFixed(digits);
        }
        if (a === "filter" && Array.isArray(target) && target.length <= 100 && c.length === 1 && c[0][0] === "predicate") {
          const [, name, condition] = c[0];
          return target.filter((item) => read(condition, { ...scope, [name]: item }));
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

  globalThis.CGORichExpressions = Object.freeze({ parse, evaluate });
})();

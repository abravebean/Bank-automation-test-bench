// A small JavaScript interpreter for the Learn Playwright editor.
//
// The site's Content Security Policy forbids eval, so learners' code is parsed with acorn and walked
// node by node. That also gives exact line numbers, a step limit for endless loops, and a way to
// notice a forgotten `await`. It covers the JavaScript the lessons need, and says so plainly when it
// meets something else.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('acorn'));
  else root.LearnInterpreter = factory(root.acorn);
})(typeof self !== 'undefined' ? self : this, (acorn) => {
  const MAX_STEPS = 200_000;
  const KIND = Symbol('kind'); // names a Playwright-like object in messages, e.g. "page"
  const PARAMS = Symbol('params'); // the names a function takes out of its first { } argument, or null
  const CLASS = Symbol('class'); // marks a class written by the learner
  const BLOCKED = new Set(['constructor', '__proto__', 'prototype']);

  class CodeError extends Error {
    /** `raw` is what real Playwright or JavaScript would print; the message is the plain version. */
    constructor(message, { line, raw } = {}) {
      super(message);
      this.line = line;
      this.raw = raw;
    }
  }

  function parse(code) {
    try {
      return acorn.parse(code, { ecmaVersion: 2022, sourceType: 'module', locations: true });
    } catch (err) {
      const line = err.loc?.line;
      const raw = `SyntaxError: ${err.message}`;
      if (/Unterminated string/.test(err.message)) throw new CodeError('A piece of text is missing its closing quote mark.', { line, raw });
      if (/Unterminated template/.test(err.message)) throw new CodeError('A piece of text is missing its closing backtick (`).', { line, raw });
      if (/already been declared/.test(err.message)) throw new CodeError('Two variables have the same name. Rename one of them.', { line, raw });
      if (/await/i.test(err.message)) throw new CodeError('`await` only works inside a function marked `async`.', { line, raw });
      const atEnd = err.pos >= code.trimEnd().length;
      throw new CodeError(
        atEnd
          ? 'The code ends too early. A closing `}` or `)` is probably missing, often the last `});`.'
          : 'JavaScript can\'t read this line. Look here and on the line above for a missing quote, bracket or comma.',
        { line, raw }
      );
    }
  }

  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  }

  function didYouMean(name, options) {
    const best = options
      .map((o) => [distance(name.toLowerCase(), o.toLowerCase()), o])
      .sort((x, y) => x[0] - y[0])[0];
    return best && best[0] <= Math.max(2, Math.floor(name.length / 3)) ? ` Did you mean \`${best[1]}\`?` : '';
  }

  /** Suggests a method of the learner's own class when a name is misspelled. */
  function methodHint(self, name) {
    const names = [];
    for (let p = self; p && typeof p === 'object' && p !== Object.prototype && !Array.isArray(p); p = Object.getPrototypeOf(p)) names.push(...Object.getOwnPropertyNames(p));
    return name && names.length ? didYouMean(name, names) : '';
  }

  const isPromise = (v) => v !== null && typeof v === 'object' && typeof v.then === 'function';
  const missingAwait = (line) =>
    new CodeError('`await` is missing here. Without it, Playwright doesn\'t wait for this step, and a real test could say "passed" without checking anything.', { line });

  class Scope {
    constructor(parent) {
      this.parent = parent;
      this.vars = new Map();
    }
    find(name) {
      for (let s = this; s; s = s.parent) if (s.vars.has(name)) return s;
      return null;
    }
    names() {
      return [...this.vars.keys(), ...(this.parent ? this.parent.names() : [])];
    }
    declare(name, value, constant = false) {
      this.vars.set(name, { value, constant });
    }
  }

  const RETURN = Symbol('return');
  const BREAK = Symbol('break');
  const CONTINUE = Symbol('continue');

  const BINARY = {
    '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b, '**': (a, b) => a ** b,
    '===': (a, b) => a === b, '!==': (a, b) => a !== b, '==': (a, b) => a == b, '!=': (a, b) => a != b, // eslint-disable-line eqeqeq
    '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b,
    in: (a, b) => a in b, instanceof: (a, b) => a instanceof b,
  };

  class Interpreter {
    /** `modules`: what `import ... from` can load, e.g. { '@playwright/test': { test, expect } }. */
    constructor({ modules = {}, globals = {} } = {}) {
      this.modules = modules;
      this.steps = 0;
      this.global = new Scope(null);
      const all = {
        console: { log() {} }, Math, Date, JSON, Number, String, Boolean, Array, Object, RegExp, Error, Map, Set, Promise,
        parseInt, parseFloat, isNaN, undefined, NaN, Infinity,
        require: (name) => this.load(name),
        ...globals,
      };
      for (const [k, v] of Object.entries(all)) this.global.declare(k, v, true);
    }

    load(name, line) {
      if (!Object.hasOwn(this.modules, name)) {
        throw new CodeError(`This practice page can only import from '@playwright/test', not '${name}'.`, { line });
      }
      return this.modules[name];
    }

    async run(ast) {
      const scope = new Scope(this.global);
      await this.driveAsync(this.block(ast.body, scope));
    }

    // Generators yield a promise at each `await`; everything else runs straight through.
    async driveAsync(gen) {
      let step = gen.next();
      while (!step.done) {
        let value;
        let failed = false;
        try {
          value = await step.value;
        } catch (err) {
          failed = true;
          value = err;
        }
        step = failed ? gen.throw(value) : gen.next(value);
      }
      return step.value;
    }

    driveSync(gen) {
      return gen.next().value; // acorn already rejects `await` outside async functions
    }

    tick(node) {
      if (++this.steps > MAX_STEPS) throw new CodeError('This code ran for too long. Check for a loop that never ends.', { line: node.loc.start.line });
    }

    makeFunction(node, scope) {
      const interp = this;
      const arrow = node.type === 'ArrowFunctionExpression';
      const body = function* (args, self) {
        const local = new Scope(scope);
        if (!arrow) local.declare('this', self, true);
        for (let i = 0; i < node.params.length; i++) {
          const p = node.params[i];
          if (p.type === 'RestElement') yield* interp.bind(p.argument, args.slice(i), local, false);
          else yield* interp.bind(p, args[i], local, false);
        }
        if (node.body.type !== 'BlockStatement') return yield* interp.ev(node.body, local);
        const out = yield* interp.block(node.body.body, local);
        return out?.signal === RETURN ? out.value : undefined;
      };
      if (node.generator) throw new CodeError('Generator functions aren\'t supported on this practice page.', { line: node.loc.start.line });
      const fn = node.async
        ? function (...args) { return interp.driveAsync(body(args, this)); }
        : function (...args) { return interp.driveSync(body(args, this)); };
      const first = node.params[0];
      fn[PARAMS] = !first ? [] : first.type === 'ObjectPattern' ? first.properties.map((p) => p.key?.name) : null;
      return fn;
    }

    /** A learner's class. `init` fills in a new object; methods live on `proto`, so `extends` works. */
    * makeClass(node, scope) {
      const interp = this;
      const parent = node.superClass ? yield* this.ev(node.superClass, scope) : null;
      if (parent && !parent[CLASS]) throw new CodeError('A class here can only extend another class from this file.', { line: node.loc.start.line });
      const local = new Scope(scope);
      const cls = { [CLASS]: true, name: node.id?.name ?? 'class', proto: Object.create(parent?.proto ?? Object.prototype) };
      if (node.id) local.declare(node.id.name, cls, true);
      if (parent) local.declare('super', parent, true);
      let ctor = null;
      const fields = [];
      for (const m of node.body.body) {
        if (m.static || m.computed || m.key?.type === 'PrivateIdentifier' || !['MethodDefinition', 'PropertyDefinition'].includes(m.type)) throw this.unsupported(m);
        if (m.type === 'PropertyDefinition') fields.push(m);
        else if (m.kind === 'constructor') ctor = this.makeFunction(m.value, local);
        else if (m.kind === 'method') cls.proto[m.key.name] = this.makeFunction(m.value, local);
        else Object.defineProperty(cls.proto, m.key.name, { [m.kind]: this.makeFunction(m.value, local), configurable: true });
      }
      cls.init = (self, args) => {
        const setFields = () => {
          const own = new Scope(local);
          own.declare('this', self, true);
          for (const f of fields) self[f.key.name] = f.value ? interp.driveSync(interp.ev(f.value, own)) : undefined;
        };
        if (!parent) setFields();
        if (ctor) ctor.apply(self, args);
        else if (parent) parent.init(self, args);
        if (parent) setFields();
      };
      return cls;
    }

    * bind(pattern, value, scope, constant) {
      const line = pattern.loc.start.line;
      switch (pattern.type) {
        case 'Identifier':
          scope.declare(pattern.name, value, constant);
          return;
        case 'AssignmentPattern':
          yield* this.bind(pattern.left, value === undefined ? yield* this.ev(pattern.right, scope) : value, scope, constant);
          return;
        case 'ObjectPattern':
          if (value === undefined || value === null) throw new CodeError('There is nothing here to take values out of.', { line });
          for (const p of pattern.properties) {
            if (p.type === 'RestElement') throw new CodeError('`...rest` in { } isn\'t supported on this practice page.', { line });
            const key = p.computed ? yield* this.ev(p.key, scope) : p.key.name ?? p.key.value;
            yield* this.bind(p.value, this.get(value, key, line), scope, constant);
          }
          return;
        case 'ArrayPattern': {
          const items = [...value];
          for (let i = 0; i < pattern.elements.length; i++) {
            const el = pattern.elements[i];
            if (!el) continue;
            if (el.type === 'RestElement') yield* this.bind(el.argument, items.slice(i), scope, constant);
            else yield* this.bind(el, items[i], scope, constant);
          }
          return;
        }
        default:
          throw this.unsupported(pattern);
      }
    }

    unsupported(node) {
      return new CodeError('This practice page doesn\'t support that kind of JavaScript. The lessons don\'t need it.', { line: node.loc.start.line, raw: node.type });
    }

    get(obj, key, line) {
      if (obj === undefined || obj === null) {
        throw new CodeError(`There is nothing to read \`${String(key)}\` from: the value before it is ${obj}.`, { line, raw: `TypeError: Cannot read properties of ${obj} (reading '${String(key)}')` });
      }
      if (BLOCKED.has(key)) throw new CodeError(`\`${key}\` isn't available on this practice page.`, { line });
      if (isPromise(obj) && !(key in obj)) throw missingAwait(line);
      if (obj[KIND] && !(key in obj)) {
        const names = Object.keys(obj);
        throw new CodeError(`\`${obj[KIND]}\` has no \`${String(key)}\` on this practice page.${didYouMean(String(key), names)}`, { line, raw: `TypeError: ${obj[KIND]}.${String(key)} is not a function` });
      }
      return obj[key];
    }

    // Statements return { signal, value } for return/break/continue, otherwise undefined.
    * block(body, scope) {
      for (const s of body) if (s.type === 'FunctionDeclaration') scope.declare(s.id.name, this.makeFunction(s, scope));
      for (const s of body) {
        const out = yield* this.exec(s, scope);
        if (out) return out;
      }
      return undefined;
    }

    * loopBody(node, scope) {
      const out = yield* this.exec(node, scope);
      return out && out.signal !== CONTINUE ? out : undefined;
    }

    * exec(node, scope) {
      this.tick(node);
      const line = node.loc.start.line;
      switch (node.type) {
        case 'ImportDeclaration': {
          const mod = this.load(node.source.value, line);
          for (const s of node.specifiers) {
            if (s.type !== 'ImportSpecifier') throw new CodeError('Write the import like this: import { test, expect } from \'@playwright/test\';', { line });
            if (!Object.hasOwn(mod, s.imported.name)) {
              throw new CodeError(`'@playwright/test' has no \`${s.imported.name}\` here.${didYouMean(s.imported.name, Object.keys(mod))}`, { line });
            }
            scope.declare(s.local.name, mod[s.imported.name], true);
          }
          return undefined;
        }
        case 'ExpressionStatement': {
          const value = yield* this.ev(node.expression, scope);
          if (isPromise(value)) {
            value.catch(() => {}); // the step is abandoned: the missing await is the error to report
            throw missingAwait(line);
          }
          return undefined;
        }
        case 'VariableDeclaration':
          for (const d of node.declarations) {
            yield* this.bind(d.id, d.init ? yield* this.ev(d.init, scope) : undefined, scope, node.kind === 'const');
          }
          return undefined;
        case 'FunctionDeclaration':
        case 'EmptyStatement':
          return undefined;
        case 'ClassDeclaration':
          scope.declare(node.id.name, yield* this.makeClass(node, scope), true);
          return undefined;
        case 'BlockStatement':
          return yield* this.block(node.body, new Scope(scope));
        case 'ReturnStatement':
          return { signal: RETURN, value: node.argument ? yield* this.ev(node.argument, scope) : undefined };
        case 'BreakStatement':
        case 'ContinueStatement':
          if (node.label) throw this.unsupported(node);
          return { signal: node.type === 'BreakStatement' ? BREAK : CONTINUE };
        case 'IfStatement':
          if (yield* this.ev(node.test, scope)) return yield* this.exec(node.consequent, scope);
          return node.alternate ? yield* this.exec(node.alternate, scope) : undefined;
        case 'ForOfStatement': {
          const list = yield* this.ev(node.right, scope);
          if (typeof list?.[Symbol.iterator] !== 'function') throw new CodeError('`for ... of` needs a list to go through.', { line });
          for (const item of list) {
            this.tick(node);
            const local = new Scope(scope);
            if (node.left.type !== 'VariableDeclaration') throw this.unsupported(node.left);
            yield* this.bind(node.left.declarations[0].id, item, local, node.left.kind === 'const');
            const out = yield* this.loopBody(node.body, local);
            if (out?.signal === BREAK) break;
            if (out) return out;
          }
          return undefined;
        }
        case 'ForStatement': {
          const local = new Scope(scope);
          if (node.init) {
            if (node.init.type === 'VariableDeclaration') yield* this.exec(node.init, local);
            else yield* this.ev(node.init, local);
          }
          while (!node.test || (yield* this.ev(node.test, local))) {
            this.tick(node);
            const out = yield* this.loopBody(node.body, local);
            if (out?.signal === BREAK) break;
            if (out) return out;
            if (node.update) yield* this.ev(node.update, local);
          }
          return undefined;
        }
        case 'WhileStatement':
          while (yield* this.ev(node.test, scope)) {
            this.tick(node);
            const out = yield* this.loopBody(node.body, scope);
            if (out?.signal === BREAK) break;
            if (out) return out;
          }
          return undefined;
        case 'ThrowStatement':
          throw yield* this.ev(node.argument, scope);
        case 'TryStatement': {
          let out;
          try {
            out = yield* this.exec(node.block, scope);
          } catch (err) {
            if (!node.handler) throw err;
            const local = new Scope(scope);
            if (node.handler.param) yield* this.bind(node.handler.param, err, local, false);
            out = yield* this.exec(node.handler.body, local);
          } finally {
            if (node.finalizer) yield* this.exec(node.finalizer, scope);
          }
          return out;
        }
        default:
          throw this.unsupported(node);
      }
    }

    * args(nodes, scope) {
      const out = [];
      for (const a of nodes) {
        if (a.type === 'SpreadElement') out.push(...(yield* this.ev(a.argument, scope)));
        else out.push(yield* this.ev(a, scope));
      }
      return out;
    }

    * assign(target, value, scope) {
      const line = target.loc.start.line;
      if (target.type === 'Identifier') {
        const owner = scope.find(target.name);
        if (!owner) throw new CodeError(`\`${target.name}\` doesn't exist yet. Create it with \`let ${target.name} = ...\`.`, { line, raw: `ReferenceError: ${target.name} is not defined` });
        const slot = owner.vars.get(target.name);
        if (slot.constant) throw new CodeError(`\`${target.name}\` was made with \`const\`, so it can't change. Use \`let\` instead.`, { line, raw: 'TypeError: Assignment to constant variable.' });
        slot.value = value;
      } else if (target.type === 'MemberExpression') {
        const obj = yield* this.ev(target.object, scope);
        const key = target.computed ? yield* this.ev(target.property, scope) : target.property.name;
        if (BLOCKED.has(key) || typeof obj === 'function' || obj?.[KIND]) throw new CodeError('That value can\'t be changed.', { line });
        obj[key] = value;
      } else throw this.unsupported(target);
    }

    * ev(node, scope) {
      this.tick(node);
      const line = node.loc.start.line;
      switch (node.type) {
        case 'Literal':
          return node.regex ? new RegExp(node.regex.pattern, node.regex.flags) : node.value;
        case 'TemplateLiteral': {
          let text = node.quasis[0].value.cooked;
          for (let i = 0; i < node.expressions.length; i++) text += String(yield* this.ev(node.expressions[i], scope)) + node.quasis[i + 1].value.cooked;
          return text;
        }
        case 'Identifier': {
          const owner = scope.find(node.name);
          if (!owner) {
            const blank = /^_+$/.test(node.name);
            throw new CodeError(blank ? 'There is still a blank to fill in here.' : `\`${node.name}\` doesn't exist here.${didYouMean(node.name, scope.names())}`, { line, raw: `ReferenceError: ${node.name} is not defined` });
          }
          return owner.vars.get(node.name).value;
        }
        case 'ThisExpression':
          return scope.find('this')?.vars.get('this').value;
        case 'ClassExpression':
          return yield* this.makeClass(node, scope);
        case 'AwaitExpression': {
          const value = yield* this.ev(node.argument, scope);
          try {
            return yield value;
          } catch (err) {
            if (err instanceof CodeError && !err.line) err.line = line;
            throw err;
          }
        }
        case 'ArrowFunctionExpression':
        case 'FunctionExpression':
          return this.makeFunction(node, scope);
        case 'ChainExpression':
          return yield* this.ev(node.expression, scope);
        case 'MemberExpression': {
          const obj = yield* this.ev(node.object, scope);
          if (node.optional && (obj === undefined || obj === null)) return undefined;
          const key = node.computed ? yield* this.ev(node.property, scope) : node.property.name;
          return this.get(obj, key, node.property.loc.start.line);
        }
        case 'CallExpression':
          return yield* this.call(node, scope);
        case 'NewExpression': {
          const Ctor = yield* this.ev(node.callee, scope);
          if (Ctor?.[CLASS]) {
            const made = Object.create(Ctor.proto);
            Ctor.init(made, yield* this.args(node.arguments, scope));
            return made;
          }
          if (![Date, RegExp, Error, Map, Set, Array].includes(Ctor)) throw this.unsupported(node);
          return new Ctor(...(yield* this.args(node.arguments, scope)));
        }
        case 'ArrayExpression':
          return yield* this.args(node.elements, scope);
        case 'ObjectExpression': {
          const out = {};
          for (const p of node.properties) {
            if (p.type === 'SpreadElement') Object.assign(out, yield* this.ev(p.argument, scope));
            else {
              const key = p.computed ? yield* this.ev(p.key, scope) : p.key.name ?? p.key.value;
              if (BLOCKED.has(key)) throw this.unsupported(p);
              out[key] = yield* this.ev(p.value, scope);
            }
          }
          return out;
        }
        case 'BinaryExpression': {
          if (!BINARY[node.operator]) throw this.unsupported(node);
          const a = yield* this.ev(node.left, scope);
          return BINARY[node.operator](a, yield* this.ev(node.right, scope));
        }
        case 'LogicalExpression': {
          const a = yield* this.ev(node.left, scope);
          if (node.operator === '&&') return a && (yield* this.ev(node.right, scope));
          if (node.operator === '||') return a || (yield* this.ev(node.right, scope));
          return a ?? (yield* this.ev(node.right, scope));
        }
        case 'UnaryExpression': {
          if (node.operator === 'delete') throw this.unsupported(node);
          const v = yield* this.ev(node.argument, scope);
          return { '!': () => !v, '-': () => -v, '+': () => +v, typeof: () => typeof v, void: () => undefined, '~': () => ~v }[node.operator]();
        }
        case 'ConditionalExpression':
          return (yield* this.ev(node.test, scope)) ? yield* this.ev(node.consequent, scope) : yield* this.ev(node.alternate, scope);
        case 'AssignmentExpression': {
          let value = yield* this.ev(node.right, scope);
          if (node.operator !== '=') {
            const op = BINARY[node.operator.slice(0, -1)];
            if (!op) throw this.unsupported(node);
            value = op(yield* this.ev(node.left, scope), value);
          }
          yield* this.assign(node.left, value, scope);
          return value;
        }
        case 'UpdateExpression': {
          const old = yield* this.ev(node.argument, scope);
          const next = node.operator === '++' ? old + 1 : old - 1;
          yield* this.assign(node.argument, next, scope);
          return node.prefix ? next : old;
        }
        default:
          throw this.unsupported(node);
      }
    }

    * call(node, scope) {
      let self;
      let fn;
      const at = node.callee.type === 'MemberExpression' ? node.callee.property : node.callee;
      const line = at.loc.start.line;
      if (node.callee.type === 'Super') {
        const parent = scope.find('super').vars.get('super').value;
        parent.init(scope.find('this').vars.get('this').value, yield* this.args(node.arguments, scope));
        return undefined;
      }
      if (node.callee.type === 'MemberExpression' && node.callee.object.type === 'Super') {
        self = scope.find('this').vars.get('this').value;
        fn = scope.find('super').vars.get('super').value.proto[node.callee.property.name];
      } else if (node.callee.type === 'MemberExpression') {
        self = yield* this.ev(node.callee.object, scope);
        if (node.callee.optional && (self === undefined || self === null)) return undefined;
        const key = node.callee.computed ? yield* this.ev(node.callee.property, scope) : node.callee.property.name;
        fn = this.get(self, key, line);
      } else fn = yield* this.ev(node.callee, scope);
      if (node.optional && (fn === undefined || fn === null)) return undefined;
      if (fn?.[CLASS]) throw new CodeError(`\`${fn.name}\` is a class. Make one with \`new ${fn.name}(...)\`.`, { line, raw: `TypeError: Class constructor ${fn.name} cannot be invoked without 'new'` });
      if (typeof fn !== 'function') throw new CodeError(`\`${at.name ?? 'This'}\` isn't something you can call with ( ).${methodHint(self, at.name)}`, { line, raw: `TypeError: ${at.name ?? 'value'} is not a function` });
      const args = yield* this.args(node.arguments, scope);
      try {
        return fn.apply(self, args);
      } catch (err) {
        if (err instanceof CodeError && !err.line) err.line = line;
        throw err;
      }
    }
  }

  return { Interpreter, CodeError, KIND, PARAMS, parse, didYouMean, isPromise, missingAwait };
});

// Plain-English explanations for any line of a learner's code, built from the parsed code itself, so
// they also work on code the learner wrote, not only on the lesson examples.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./interpreter.js'));
  else root.LearnExplain = factory(root.LearnInterpreter);
})(typeof self !== 'undefined' ? self : this, ({ parse }) => {
  const LOCATORS = ['getByRole', 'getByLabel', 'getByText', 'getByTestId', 'getByPlaceholder', 'locator'];
  const ROLE_WORDS = { textbox: 'text box', combobox: 'drop-down list', alert: 'warning message', status: 'status message', listitem: 'list item' };

  function explainer(code) {
    const src = (n) => code.slice(n.start, n.end);
    const unwrap = (n) => (n?.type === 'AwaitExpression' ? n.argument : n);

    const value = (n) => {
      if (!n) return 'nothing';
      if (n.type === 'Literal') return n.regex ? `text matching ${n.raw}` : typeof n.value === 'string' ? `"${n.value}"` : n.raw;
      if (n.type === 'Identifier') return `the value stored in \`${n.name}\``;
      if (n.type === 'TemplateLiteral') return `the text ${src(n)}`;
      return `\`${src(n)}\``;
    };
    const option = (call, key) => call.arguments[1]?.properties?.find((p) => p.key?.name === key)?.value;

    /** Splits page.getByRole(...).fill(...) into its calls, left to right. */
    const chain = (n) => {
      const out = [];
      for (let cur = n; cur;) {
        if (cur.type === 'CallExpression' && cur.callee.type === 'MemberExpression') {
          out.unshift({ name: cur.callee.property.name, call: cur, code: `.${code.slice(cur.callee.property.start, cur.end)}` });
          cur = cur.callee.object;
        } else if (cur.type === 'MemberExpression') {
          out.unshift({ name: cur.property.name, code: `.${src(cur.property)}` });
          cur = cur.object;
        } else {
          out.unshift({ name: cur.type === 'Identifier' ? cur.name : null, node: cur, code: src(cur) });
          cur = null;
        }
      }
      return out;
    };

    const findPhrase = ({ name, call }) => {
      const arg = call.arguments[0];
      if (name === 'getByRole') {
        const role = arg?.value ?? 'thing';
        const named = option(call, 'name');
        return `the ${ROLE_WORDS[role] ?? role}${named ? ` named ${value(named)}` : ''}`;
      }
      if (name === 'getByLabel') return `the box labelled ${value(arg)}`;
      if (name === 'getByText') return `the text ${value(arg)}`;
      if (name === 'getByTestId') return `the element with the test id ${value(arg)}`;
      if (name === 'getByPlaceholder') return `the box with the grey hint ${value(arg)}`;
      return `the element matching the CSS selector ${value(arg)}`;
    };

    /** "the button named "Login"" for a locator expression. */
    const target = (n) => {
      const links = chain(n);
      const finds = links.filter((l) => l.call && LOCATORS.includes(l.name));
      if (!finds.length) return links[0].name === 'page' && links.length === 1 ? 'the page' : `\`${src(n)}\``;
      let text = finds.reverse().map(findPhrase).join(' inside ');
      for (const l of links) {
        if (l.name === 'first') text = `the first match for ${text}`;
        if (l.name === 'last') text = `the last match for ${text}`;
        if (l.name === 'nth') text = `match number ${Number(l.call.arguments[0]?.value) + 1} for ${text}`;
      }
      return text;
    };

    const ACTIONS = {
      goto: (l) => [`Open the web page at ${value(l.call.arguments[0])}.`, 'Go to this web address, like typing it in the address bar.'],
      fill: (l, t) => [`Type ${value(l.call.arguments[0])} into ${t}.`, 'Type this text. It replaces anything already there.'],
      click: (l, t) => [`Click ${t}.`, 'Click it, like a person with a mouse.'],
      press: (l, t) => [`Press the ${value(l.call.arguments[0])} key in ${t}.`, 'Press this key.'],
      clear: (l, t) => [`Empty ${t}.`, 'Delete what is typed there.'],
      selectOption: (l, t) => [`Choose ${value(l.call.arguments[0])} in ${t}.`, 'Pick this option from the list.'],
      textContent: (l, t) => [`Read the text of ${t}.`, 'Read the text inside it.'],
      innerText: (l, t) => [`Read the text of ${t}.`, 'Read the text inside it.'],
      inputValue: (l, t) => [`Read what is typed in ${t}.`, 'Read what is typed there.'],
      count: (l, t) => [`Count how many times ${t} appears.`, 'Count the matches.'],
      isVisible: (l, t) => [`Look whether ${t} is showing right now.`, 'Yes or no: is it showing?'],
      waitForTimeout: (l) => [`Do nothing for ${value(l.call.arguments[0])} milliseconds.`, 'A fixed pause. Avoid it: Playwright already waits for you.'],
      reload: () => ['Reload the page.', 'Like the refresh button.'],
    };
    const CHECKS = {
      toBeVisible: () => 'is showing on the page',
      toBeHidden: () => 'is not showing',
      toHaveText: (w) => `says exactly ${w}`,
      toContainText: (w) => `has ${w} somewhere in its text`,
      toHaveValue: (w) => `has ${w} typed in it`,
      toHaveCount: (w) => `appears ${w} time(s)`,
      toBeEnabled: () => 'can be used',
      toBeDisabled: () => 'is switched off',
      toHaveTitle: (w) => `has the title ${w} on its browser tab`,
      toHaveURL: (w) => `is at the address ${w}`,
      toBe: (w) => `is exactly ${w}`,
      toEqual: (w) => `equals ${w}`,
      toContain: (w) => `contains ${w}`,
      toBeGreaterThan: (w) => `is more than ${w}`,
      toBeLessThan: (w) => `is less than ${w}`,
    };

    const AWAIT_PART = { code: 'await', say: 'Wait until this step has finished before going to the next line.' };

    function expression(n) {
      const waits = n.type === 'AwaitExpression';
      const inner = unwrap(n);
      const parts = waits ? [AWAIT_PART] : [];
      const links = chain(inner);
      const last = links[links.length - 1];
      const head = links[0];

      if (head.node?.type === 'CallExpression' && head.node.callee.name === 'expect') {
        const subject = head.node.arguments[0];
        const not = links.some((l) => l.name === 'not');
        const what = subject?.type === 'Identifier' && subject.name !== 'page' ? value(subject) : subject ? target(subject) : 'something';
        const says = CHECKS[last.name]?.(value(last.call?.arguments[0]));
        parts.push({ code: head.code, say: `The thing to check: ${what}.` });
        if (not) parts.push({ code: '.not', say: 'Turns the check around: this must NOT be true.' });
        if (last !== head) parts.push({ code: last.code, say: says ? `What must be true: it ${says}.` : 'The kind of check.' });
        return { summary: says ? `Check that ${what} ${says}.${not ? ' The .not turns this around: it must not be true.' : ''} If not, the test fails.` : 'Check something. If it isn\'t true, the test fails.', parts };
      }

      const action = ACTIONS[last.name];
      if (action && last.call) {
        const receiver = last.call.callee.object;
        const [summary, partSay] = action(last, target(receiver));
        if (head.name === 'page') parts.push({ code: 'page', say: 'The browser tab your test controls.' });
        else parts.push({ code: head.code, say: `What you stored in \`${head.code}\` earlier.` });
        for (const l of links.slice(1, -1)) parts.push({ code: l.code, say: l.call && LOCATORS.includes(l.name) ? `Find ${findPhrase(l)}.` : 'Choose which match to use.' });
        parts.push({ code: last.code, say: partSay });
        return { summary, parts };
      }
      if (links.some((l) => l.call && LOCATORS.includes(l.name))) return { summary: `Point at ${target(inner)}.`, parts };
      if (inner.type === 'CallExpression' && inner.callee.type === 'Identifier') return { summary: `Run the function \`${inner.callee.name}\`${inner.arguments.length ? ` with ${inner.arguments.map(value).join(' and ')}` : ''}.`, parts };
      return { summary: `Work out \`${src(inner)}\`.`, parts };
    }

    const testParts = (call, first) => {
      const fn = call.arguments[call.arguments.length - 1];
      return [
        ...first,
        ...(fn?.async ? [{ code: 'async', say: 'This function is allowed to use `await`.' }] : []),
        ...(fn?.params?.length ? [{ code: src(fn.params[0]), say: 'Playwright gives you a fresh browser tab, called `page`.' }] : []),
        { code: '=> {', say: 'The steps start here and end at the matching `});`.' },
      ];
    };

    /** `line` is where the reader clicked: a block explains its first and last line, its body explains itself. */
    function statement(node, line) {
      const start = node.loc.start.line;
      const end = node.loc.end.line;
      const blocks = [];
      const collect = (n) => {
        if (!n || typeof n !== 'object') return;
        if (n.type === 'BlockStatement') return void blocks.push(n);
        for (const [k, v] of Object.entries(n)) if (k !== 'loc') (Array.isArray(v) ? v : [v]).forEach(collect);
      };
      collect(node);
      for (const b of blocks) {
        const inside = b.body.find((s) => s.loc.start.line <= line && line <= s.loc.end.line);
        if (inside && !(line === start && inside.loc.start.line !== start)) return statement(inside, line);
      }

      const call = node.type === 'ExpressionStatement' ? unwrap(node.expression) : null;
      const callee = call?.type === 'CallExpression' ? src(call.callee) : '';
      const kind = { test: 'test', 'test.beforeEach': 'set-up', 'test.afterEach': 'clean-up', 'test.describe': 'group' }[callee];
      if (blocks.length && line === end && line !== start) return { summary: kind ? `The end of the ${kind}.` : 'The end of this block.', parts: [] };

      switch (node.type) {
        case 'ImportDeclaration':
          return {
            summary: `Bring in Playwright's tools: ${node.specifiers.map((s) => `\`${s.local.name}\``).join(' and ')}.`,
            parts: node.specifiers.map((s) => ({ code: s.local.name, say: { test: 'Makes a test.', expect: 'Checks that something is true.' }[s.local.name] ?? 'A tool from Playwright.' })).concat({ code: src(node.source), say: 'The package the tools come from.' }),
          };
        case 'VariableDeclaration': {
          const d = node.declarations[0];
          const name = src(d.id);
          const worked = d.init && /AwaitExpression|CallExpression/.test(d.init.type) && chain(unwrap(d.init)).some((l) => l.call && (ACTIONS[l.name] || LOCATORS.includes(l.name))) ? expression(d.init) : null;
          return {
            summary: `Store ${worked ? 'the result of this step' : value(d.init)} under the name \`${name}\`, to use later.${worked ? ` The step: ${worked.summary}` : ''}`,
            parts: [
              { code: node.kind, say: node.kind === 'const' ? 'Make a named value that won\'t change.' : 'Make a named value that can change.' },
              { code: name, say: 'The name you picked.' },
              ...(d.init ? [{ code: src(d.init), say: /Date\.now\(\)/.test(src(d.init)) ? 'Date.now() is the current time as a long number, so the result is different on every run.' : 'The value it holds.' }] : []),
            ],
          };
        }
        case 'FunctionDeclaration':
          return { summary: `Make a function called \`${node.id.name}\`: steps you can run by name.`, parts: [] };
        case 'IfStatement':
          return { summary: `Only do the next steps if this is true: \`${src(node.test)}\`.`, parts: [] };
        case 'ForOfStatement':
          return { summary: `Repeat the next steps once for each item in \`${src(node.right)}\`.`, parts: [] };
        case 'ReturnStatement':
          return { summary: 'Finish the function and hand back this value.', parts: [] };
        case 'ExpressionStatement':
          if (kind === 'test') return { summary: `Start a test called ${value(call.arguments[0])}. The name should say what must be true.`, parts: testParts(call, [{ code: 'test', say: 'Makes one test.' }, { code: call.arguments[0] ? src(call.arguments[0]) : '', say: 'The name you see in the results.' }]) };
          if (kind === 'set-up') return { summary: 'Do these steps before every test in this file.', parts: testParts(call, [{ code: 'test.beforeEach', say: 'Runs once before each test, so you write shared steps one time.' }]) };
          if (kind === 'clean-up') return { summary: 'Do these steps after every test in this file.', parts: [] };
          if (kind === 'group') return { summary: `Group the tests inside under the name ${value(call.arguments[0])}.`, parts: [] };
          return expression(node.expression);
        default:
          return { summary: `Part of the code: \`${src(node).split('\n')[0]}\``, parts: [] };
      }
    }
    return statement;
  }

  /** @returns {{ summary: string, parts: { code: string, say: string }[] } | null} null for an empty line */
  function explainLine(code, line) {
    const text = (code.split('\n')[line - 1] ?? '').trim();
    if (!text) return null;
    if (text.startsWith('//')) return { summary: 'A note for people. The computer skips everything after `//`.', parts: [] };
    if (/(^|[^\w])_{3,}/.test(text)) return { summary: 'This line has a blank (`___`) for you to fill in.', parts: [] };
    let ast;
    try {
      ast = parse(code);
    } catch (err) {
      return { summary: err.line === line ? err.message : `The code can't be read yet, so it can't be explained. Look at line ${err.line}: ${err.message}`, parts: [] };
    }
    const node = ast.body.find((s) => s.loc.start.line <= line && line <= s.loc.end.line);
    return node ? explainer(code)(node, line) : null;
  }

  return { explainLine };
});

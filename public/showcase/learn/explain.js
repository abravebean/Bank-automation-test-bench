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

    const filterWords = (call) =>
      (call.arguments[0]?.properties ?? [])
        .map((p) => ({ hasText: `with the text ${value(p.value)}`, hasNotText: `without the text ${value(p.value)}`, has: `with ${value(p.value)} inside`, hasNot: `without ${value(p.value)} inside` })[p.key?.name])
        .filter(Boolean)
        .join(' and ');

    /** "the button named "Login"" for a locator expression. */
    const target = (n) => {
      const links = chain(n);
      const finds = links.filter((l) => l.call && LOCATORS.includes(l.name));
      if (!finds.length) return links[0].name === 'page' && links.length === 1 ? 'the page' : `\`${src(n)}\``;
      let text = finds.reverse().map(findPhrase).join(' inside ');
      // Anything before the first getBy: page is the whole tab, but a stored match narrows the search.
      const before = links.slice(0, links.indexOf(finds[finds.length - 1])).map((l) => l.code).join('');
      if (!/^(this\.)?page$|Page$/.test(before)) text += ` inside \`${before}\``;
      for (const l of links) {
        if (l.name === 'first') text = `the first match for ${text}`;
        if (l.name === 'last') text = `the last match for ${text}`;
        if (l.name === 'filter') text = `${text} ${filterWords(l.call)}`;
        if (l.name === 'nth') text = `match number ${Number(l.call.arguments[0]?.value) + 1} for ${text}`;
      }
      return text;
    };

    const ACTIONS = {
      goto: (l) => [`Open the web page at ${value(l.call.arguments[0])}.`, 'Go to this web address, like typing it in the address bar.'],
      fill: (l, t) => [`Type ${value(l.call.arguments[0])} into ${t}.`, 'Type this text. It replaces anything already there.'],
      click: (l, t) => [`Click ${t}.`, 'Click it, like a person with a mouse.'],
      press: (l, t) => [`Press the ${value(l.call.arguments[0])} key in ${t}.`, 'Press this key.'],
      check: (l, t) => [`Tick ${t}.`, 'Tick it, if it isn\'t ticked already.'],
      setInputFiles: (l, t) => [`Choose the file ${value(l.call.arguments[0])} in ${t}.`, 'Pick this file to upload.'],
      clear: (l, t) => [`Empty ${t}.`, 'Delete what is typed there.'],
      selectOption: (l, t) => [`Choose ${value(l.call.arguments[0])} in ${t}.`, 'Pick this option from the list.'],
      textContent: (l, t) => [`Read the text of ${t}.`, 'Read the text inside it.'],
      innerText: (l, t) => [`Read the text of ${t}.`, 'Read the text inside it.'],
      inputValue: (l, t) => [`Read what is typed in ${t}.`, 'Read what is typed there.'],
      count: (l, t) => [`Count how many times ${t} appears.`, 'Count the matches.'],
      isVisible: (l, t) => [`Look whether ${t} is showing right now.`, 'Yes or no: is it showing?'],
      waitForTimeout: (l) => [`Do nothing for ${value(l.call.arguments[0])} milliseconds.`, 'A fixed pause. Avoid it: Playwright already waits for you.'],
      reload: () => ['Reload the page.', 'Like the refresh button.'],
      route: (l) => [`Catch every call to ${value(l.call.arguments[0])} and run the next steps instead of sending it.`, 'Set a trap for calls to this address. `**` matches anything.'],
      fulfill: (l) => {
        const status = l.call.arguments[0]?.properties?.find((p) => p.key?.name === 'status');
        return [`Answer the call with a fake reply${status ? `, with status ${value(status.value)}` : ''}. The real server never sees it.`, 'Send back this made-up answer.'];
      },
      abort: () => ['Drop the call, as if the connection broke.', 'Fail the call.'],
      waitForEvent: (l) => [`Start waiting for a \`${l.call.arguments[0]?.value}\` to happen.`, 'Begin waiting. Do this before the step that causes it.'],
      waitForResponse: (l) => [`Start waiting for the answer from ${value(l.call.arguments[0])}.`, 'Begin waiting. Do this before the step that makes the call.'],
      on: (l) => [`Every time a \`${l.call.arguments[0]?.value}\` happens on the page, run \`${src(l.call.arguments[1])}\`.`, 'Listen for something on the page.'],
      newContext: () => ['Open a clean browser window, with its own cookies.', 'Like a private window.'],
      newPage: () => ['Open a new tab.', 'A tab in that window.'],
      storageState: () => ['Save the cookies and local storage, so other tests can start signed in.', 'Save who is signed in to a file.'],
      status: () => ['Read the status code of the answer.', 'The number that says how the call went.'],
      json: () => ['Read the data in the answer.', 'Turn the answer into data you can use.'],
      find: (l, t) => [`Find the first item in ${t} that fits.`, 'Goes through the list and gives back the first item where this is true.'],
    };
    const HTTP = { get: 'Ask the server for', post: 'Send data to', put: 'Replace the data at', patch: 'Change the data at', delete: 'Delete the data at' };
    for (const [name, says] of Object.entries(HTTP)) {
      ACTIONS[name] = (l) => [`${says} ${value(l.call.arguments[0])}, without using the page.`, `${says} this address.`];
    }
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
      toHaveLength: (w) => `has ${w} item(s)`,
      toBeOK: () => 'has a status code that means success',
      toHaveAttribute: (w) => `has the attribute ${w}`,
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

      const soft = head.name === 'expect' && links[1]?.name === 'soft';
      if (soft || (head.node?.type === 'CallExpression' && head.node.callee.name === 'expect')) {
        const check = soft ? links[1].call : head.node;
        const subject = check.arguments[0];
        const not = links.some((l) => l.name === 'not');
        const read = subject && ACTIONS[chain(unwrap(subject)).at(-1).name];
        const what = read ? `\`${src(subject)}\`` : subject?.type === 'Identifier' && subject.name !== 'page' ? value(subject) : subject ? target(subject) : 'something';
        const says = CHECKS[last.name]?.(value(last.call?.arguments[0]));
        parts.push({ code: src(check), say: `The thing to check: ${what}.` });
        if (not) parts.push({ code: '.not', say: 'Turns the check around: this must NOT be true.' });
        if (last !== head) parts.push({ code: last.code, say: says ? `What must be true: it ${says}.` : 'The kind of check.' });
        return { summary: says ? `Check that ${what} ${says}.${not ? ' The .not turns this around: it must not be true.' : ''} If not, the test fails${soft ? ', but it goes on to the next steps first' : ''}.` : 'Check something. If it isn\'t true, the test fails.', parts };
      }

      const action = ACTIONS[last.name];
      const own = last.name === 'goto' && !last.call?.arguments.length; // goto() of the learner's own page class
      if (action && last.call && !own) {
        const receiver = last.call.callee.object;
        const [summary, partSay] = action(last, target(receiver));
        if (head.name === 'page') parts.push({ code: 'page', say: 'The browser tab your test controls.' });
        else parts.push({ code: head.code, say: { this: 'This object: the one the class made.', request: 'Calls the server without a browser.', route: 'The call that was caught.' }[head.code] ?? `What you stored in \`${head.code}\` earlier.` });
        for (const l of links.slice(1, -1)) {
          const say = l.call && LOCATORS.includes(l.name) ? `Find ${findPhrase(l)}.`
            : l.name === 'filter' ? `Keep only matches ${filterWords(l.call)}.`
              : l.name === 'request' ? 'Calls the server with the same cookies as the page.'
                : l.call ? 'Choose which match to use.' : `The \`${l.name}\` kept in it.`;
          parts.push({ code: l.code, say });
        }
        parts.push({ code: last.code, say: partSay });
        return { summary, parts };
      }
      if (links.some((l) => l.call && LOCATORS.includes(l.name))) return { summary: `Point at ${target(inner)}.`, parts };
      if (inner.type === 'Identifier' && waits) return { summary: `Wait until \`${inner.name}\` has arrived.`, parts };
      if (inner.type === 'CallExpression' && inner.callee.name === 'use') return { summary: `Hand ${value(inner.arguments[0])} to the test and wait for the test to finish. Code after this line is clean-up.`, parts };
      if (inner.type === 'CallExpression' && inner.callee.type === 'MemberExpression') {
        const owner = src(inner.callee.object);
        return { summary: `Run \`${last.name}\` on \`${owner}\`${inner.arguments.length ? `, with ${inner.arguments.map(value).join(' and ')}` : ''}.`, parts: [...parts, { code: owner, say: 'The object that has this method.' }, { code: last.code, say: 'The method to run.' }] };
      }
      if (inner.type === 'NewExpression') return { summary: `Make a new \`${src(inner.callee)}\` object${inner.arguments.length ? `, and give it ${inner.arguments.map(value).join(' and ')}` : ''}.`, parts };
      if (inner.type === 'AssignmentExpression') {
        const { left, right } = inner;
        const what = chain(right).some((l) => l.call && LOCATORS.includes(l.name)) ? target(right) : value(right);
        return { summary: `Keep ${what} as \`${src(left)}\`${left.object?.type === 'ThisExpression' ? ', so every method in the class can use it' : ''}.`, parts: [{ code: src(left), say: left.object?.type === 'ThisExpression' ? '`this` is the object being made.' : 'The name it is stored under.' }, { code: src(right), say: 'What is stored.' }] };
      }
      if (inner.type === 'CallExpression' && inner.callee.type === 'Identifier') return { summary: `Run the function \`${inner.callee.name}\`${inner.arguments.length ? ` with ${inner.arguments.map(value).join(' and ')}` : ''}.`, parts };
      return { summary: `Work out \`${src(inner)}\`.`, parts };
    }

    const GIVEN = { page: 'a fresh browser tab, called `page`', request: 'a way to call the server directly, called `request`' };
    const givenWords = (param) => {
      const names = (param.properties ?? []).map((p) => p.key?.name).filter(Boolean);
      return `Playwright gives you ${names.map((n) => GIVEN[n] ?? `your own fixture, \`${n}\``).join(' and ') || 'the tools for this test'}.`;
    };

    const testParts = (call, first) => {
      const fn = call.arguments[call.arguments.length - 1];
      return [
        ...first,
        ...(fn?.async ? [{ code: 'async', say: 'This function is allowed to use `await`.' }] : []),
        ...(fn?.params?.length ? [{ code: src(fn.params[0]), say: givenWords(fn.params[0]) }] : []),
        { code: '=> {', say: 'The steps start here and end at the matching `});`.' },
      ];
    };

    const SETTINGS = {
      testDir: 'Look for tests in this folder.',
      fullyParallel: 'Run tests in the same file at the same time too, not only separate files.',
      forbidOnly: 'In CI, fail if someone left a `test.only` in the code. `!!` turns the value into true or false.',
      retries: 'In CI, run a failed test up to 2 more times. On your computer, don\'t retry.',
      use: 'Settings shared by every test.',
      baseURL: 'The start of every address, so tests can write `page.goto(\'/bank/\')`.',
      trace: 'Record a trace when a test fails and is tried again.',
      projects: 'Run the same tests once for each item below, here in two browsers.',
      name: 'One browser to run the tests in, set up like this device.',
    };
    const testsInside = (node) => /(^|\n)\s*test\(/.test(src(node.body));

    /** Lines inside a statement that aren't statements themselves: methods, fixtures, list items, options. */
    function piece(node, line) {
      let found = null;
      const visit = (n, inExtend) => {
        if (!n || typeof n !== 'object') return;
        if (n.loc && (n.loc.start.line > line || n.loc.end.line < line)) return;
        const extend = inExtend || (n.type === 'CallExpression' && src(n.callee) === 'test.extend');
        if (n !== node && ['MethodDefinition', 'Property', 'ObjectExpression', 'PropertyDefinition'].includes(n.type) && (n.loc.start.line === line || n.loc.end.line === line)) {
          // On a line that starts several pieces, the outermost says the most.
          if (!found || found.n.loc.start.line !== line) found = { n, extend };
        }
        for (const [k, v] of Object.entries(n)) if (k !== 'loc') (Array.isArray(v) ? v : [v]).forEach((c) => visit(c, extend));
      };
      visit(node, false);
      if (!found) return null;
      const { n, extend } = found;
      const starts = n.loc.start.line === line;
      if (n.type === 'MethodDefinition') {
        const name = n.key.name;
        if (!starts) return { summary: `The end of \`${name}\`.`, parts: [] };
        const takes = n.value.params.map((p) => `\`${src(p)}\``).join(' and ');
        if (n.kind === 'constructor') return { summary: `These steps run once, when someone writes \`new\`.${takes ? ` It is given ${takes}.` : ''}`, parts: [{ code: 'constructor', say: 'Sets up the new object.' }] };
        return { summary: `A method called \`${name}\`: something this object can do.${takes ? ` It needs ${takes}.` : ''}`, parts: n.value.async ? [{ code: 'async', say: 'It uses `await` inside, so call it with `await` too.' }] : [] };
      }
      if (n.type === 'Property' && extend && /Function/.test(n.value.type)) {
        return starts
          ? { summary: `A fixture called \`${n.key.name}\`. It runs only for tests that ask for it.`, parts: [{ code: src(n.value.params[0]), say: 'What this fixture itself needs.' }, ...(n.value.params[1] ? [{ code: src(n.value.params[1]), say: 'Call this to hand your value to the test.' }] : [])] }
          : { summary: `The end of the \`${n.key.name}\` fixture.`, parts: [] };
      }
      if (n.type === 'Property' && starts && SETTINGS[n.key.name] && /defineConfig/.test(code)) return { summary: SETTINGS[n.key.name], parts: [] };
      if (n.type === 'Property' && starts && n.loc.end.line > line) return { summary: `Set \`${src(n.key)}\`. Its values are on the next lines.`, parts: [] };
      if (n.type === 'Property') return starts ? { summary: `Set \`${src(n.key)}\` to ${value(n.value)}.`, parts: [] } : { summary: 'The end of these values.', parts: [] };
      if (n.type === 'ObjectExpression') {
        if (!starts) return { summary: 'The end of these values.', parts: [] };
        return { summary: `One item: ${n.properties.map((p) => (p.key ? `\`${src(p.key)}\` is ${value(p.value)}` : src(p))).join(', and ')}.`, parts: [] };
      }
      return { summary: `Keep a value called \`${src(n.key)}\` in every object of this class.`, parts: [] };
    }

    /** Names for \`const x = test.extend(...)\`, which work like \`test\`. */
    const testNames = new Set(['test', ...[...code.matchAll(/const\s+(\w+)\s*=\s*\w+\.extend\(/g)].map((m) => m[1])]);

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
      const kind = testNames.has(callee) ? 'test' : { 'test.beforeEach': 'set-up', 'test.afterEach': 'clean-up', 'test.describe': 'group' }[callee];
      const isTest = Boolean(kind);
      if (line !== start && !isTest) {
        const part = piece(node, line);
        if (part) return part;
      }
      if (node.type === 'ClassDeclaration' && line === end && line !== start) return { summary: `The end of the \`${node.id.name}\` class.`, parts: [] };
      if (node.type === 'VariableDeclaration' && line === end && line !== start) return { summary: `The end of \`${src(node.declarations[0].id)}\`.`, parts: [] };
      if (blocks.length && line === end && line !== start) return { summary: kind ? `The end of the ${kind}.` : 'The end of this block.', parts: [] };

      switch (node.type) {
        case 'ImportDeclaration':
          return {
            summary: `Bring in Playwright's tools: ${node.specifiers.map((s) => `\`${s.local.name}\``).join(' and ')}.`,
            parts: node.specifiers.map((s) => ({ code: s.local.name, say: { defineConfig: 'Helps your editor suggest settings.', devices: 'Ready-made settings for browsers and phones.', test: 'Makes a test.', expect: 'Checks that something is true.' }[s.local.name] ?? 'A tool from Playwright.' })).concat({ code: src(node.source), say: 'The package the tools come from.' }),
          };
        case 'VariableDeclaration': {
          const d = node.declarations[0];
          const name = src(d.id);
          const init = unwrap(d.init);
          if (init?.type === 'CallExpression' && /\.extend$/.test(src(init.callee))) {
            return { summary: `Make your own version of \`test\`, called \`${name}\`, with extra fixtures.`, parts: [{ code: src(init.callee), say: 'Copies `test` and adds what is inside the curly brackets.' }] };
          }
          if (init?.type === 'ArrayExpression' && node.loc.end.line > start) return { summary: `Make a list called \`${name}\`. Each line below is one item.`, parts: [] };
          if (init?.type === 'NewExpression') return { summary: `Make a new \`${src(init.callee)}\` object and call it \`${name}\`.${init.arguments.length ? ` It is given ${init.arguments.map(value).join(' and ')}.` : ''}`, parts: [{ code: 'new', say: 'Makes an object from a class and runs its constructor.' }] };
          const worked = d.init && /AwaitExpression|CallExpression/.test(d.init.type) && (unwrap(d.init).type === 'Identifier' || chain(unwrap(d.init)).some((l) => l.call && (ACTIONS[l.name] || LOCATORS.includes(l.name)))) ? expression(d.init) : null;
          return {
            summary: `Store ${worked ? 'the result of this step' : value(d.init)} under the name ${d.id.type === 'ObjectPattern' ? d.id.properties.map((p) => src(p.value ?? p)).map((x) => `\`${x}\``).join(' and ') : `\`${name}\``}, to use later.${worked ? ` The step: ${worked.summary}` : ''}`,
            parts: [
              { code: node.kind, say: node.kind === 'const' ? 'Make a named value that won\'t change.' : 'Make a named value that can change.' },
              { code: name, say: 'The name you picked.' },
              ...(d.init ? [{ code: src(d.init), say: /Date\.now\(\)/.test(src(d.init)) ? 'Date.now() is the current time as a long number, so the result is different on every run.' : 'The value it holds.' }] : []),
            ],
          };
        }
        case 'ExportDefaultDeclaration':
          return { summary: line === end && line !== start ? 'The end of the settings.' : 'The settings for the whole test suite. Playwright reads them from `playwright.config.js`.', parts: [] };
        case 'ClassDeclaration':
          return { summary: `Make a class called \`${node.id.name}\`: a recipe for objects that know how to use one page.`, parts: [{ code: 'class', say: 'Starts the recipe.' }] };
        case 'FunctionDeclaration':
          return { summary: `Make a function called \`${node.id.name}\`: steps you can run by name.`, parts: [] };
        case 'IfStatement':
          return { summary: `Only do the next steps if this is true: \`${src(node.test)}\`.`, parts: [] };
        case 'ForOfStatement':
          return { summary: `Repeat the next steps once for each item in \`${src(node.right)}\`.${testsInside(node) ? ' Each time makes a separate test.' : ''}`, parts: [{ code: src(node.left), say: 'The name for the current item, or for its parts.' }] };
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

import type { RepoSnapshot } from '../analyzer/analyze';

/**
 * Three small repositories that ship with the app, so the map can be tried without a network or a GitHub request.
 * They go through exactly the same analyzer as a real repository. Only the vulnerability check still asks OSV.dev.
 */

export interface Sample {
  id: string;
  name: string;
  blurb: string;
  snapshot: () => RepoSnapshot;
}

function filler(prefix: string, lines: number): string {
  const out: string[] = [];
  for (let i = 0; out.length < lines; i++) out.push(`function ${prefix}${i}(a) {`, `  return a + ${i};`, '}', '');
  return `${out.slice(0, lines).join('\n')}\n`;
}

interface Def {
  id: string;
  name: string;
  blurb: string;
  files: Record<string, string>;
  /** File path to the date of its last change. */
  dates: Record<string, string>;
}

function sample(def: Def): Sample {
  return {
    id: def.id,
    name: def.name,
    blurb: def.blurb,
    snapshot() {
      const paths = Object.keys(def.files);
      const sources = new Map(Object.entries(def.files).filter(([p]) => /\.[cm]?[jt]sx?$/.test(p)));
      return {
        name: def.name,
        paths,
        sources,
        packageJson: def.files['package.json'],
        tsconfig: def.files['tsconfig.json'],
        skippedFiles: 0,
        lastChanged: (path) => Promise.resolve(def.dates[path] ? new Date(def.dates[path]) : null),
      };
    },
  };
}

const expressApp = sample({
  id: 'haunted-express',
  name: 'sample/haunted-express',
  blurb: 'An Express API that nobody has touched since 2021.',
  files: {
    'package.json': JSON.stringify({ name: 'haunted-express', main: 'src/index.js', scripts: { test: 'node --test test/' }, dependencies: { express: '4.16.0', lodash: '4.17.15', minimist: '1.2.0', 'node-fetch': '2.6.0' } }, null, 2),
    'src/index.js': "const express = require('express');\nconst users = require('./routes/users');\nconst app = express();\napp.use('/users', users);\napp.listen(3000);\n",
    'src/routes/users.js': "const _ = require('lodash');\nconst { fmt } = require('../utils/format');\nconst q = require('../db/queries');\n// TODO: add pagination before the launch\nmodule.exports = (req, res) => res.send(_.map(q.all(), fmt));\n",
    'src/utils/format.js':
      "// HACK: dates are strings here because the old client sends them that way\nconst util = require('util');\nconst fs = require('fs');\nexports.fmt = (u) => ({ ...u, name: util.isString(u.name) ? u.name.trim() : '' });\nexports.readable = (p) => {\n  try {\n    fs.accessSync(p, fs.R_OK);\n    return true;\n  } catch {\n    return false;\n  }\n};\n",
    'src/db/queries.js': `// FIXME: split this file per table\nexports.all = () => [];\n${filler('query', 460)}`,
    'src/utils/legacyAuth.js': "exports.check = (token) => token === 'secret';\n",
    'src/helpers/oldLogger.js': "const { check } = require('../utils/legacyAuth');\nexports.log = (m) => check(m) && console.log(m);\n",
    'test/users.test.js': "const users = require('../src/routes/users');\nrequire('node:test')('loads', () => users);\n",
  },
  dates: { 'src/routes/users.js': '2021-05-12', 'src/utils/format.js': '2020-11-03', 'src/db/queries.js': '2021-02-18' },
});

const reactApp = sample({
  id: 'crypt-react',
  name: 'sample/crypt-react',
  blurb: 'A Vite and React app with components that were never deleted.',
  files: {
    'package.json': JSON.stringify({ name: 'crypt-react', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^18.2.0', 'react-dom': '^18.2.0', axios: '0.21.0', jquery: '3.4.0' } }, null, 2),
    'tsconfig.json': '{\n  // paths are written with comments, as real tsconfig files often are\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], }, },\n}\n',
    'src/main.tsx': "import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.body).render(<App />);\n",
    'src/App.tsx': "import Header from '@/components/Header';\nimport Footer from '@/components/Footer';\nimport Dashboard from '@/pages/Dashboard';\nexport default function App() {\n  return (<><Header /><Dashboard /><Footer /></>);\n}\n",
    'src/components/Header.tsx': "// TODO: replace the logo with the new brand\nexport default function Header() {\n  return <h1>Crypt</h1>;\n}\n",
    'src/components/Footer.tsx': "export default function Footer() {\n  return <footer>Don't panic</footer>;\n}\n",
    'src/pages/Dashboard.tsx': `// FIXME: this page does everything\nimport axios from 'axios';\nexport default function Dashboard() {\n  void axios;\n  return <main />;\n}\n${filler('widget', 520)}`,
    'src/components/OldBanner.tsx': "export default function OldBanner() {\n  return <div>Black Friday 2019</div>;\n}\n",
    'src/hooks/useLegacyStore.ts': "import { fmtDate } from '../utils/dates';\nexport const useLegacyStore = () => fmtDate(new Date());\n",
    'src/utils/dates.ts': "// HACK: timezone offset is hard coded\nexport const fmtDate = (d: Date) => d.toISOString();\n",
  },
  dates: { 'src/components/Header.tsx': '2020-08-30', 'src/pages/Dashboard.tsx': '2022-01-09', 'src/utils/dates.ts': '2019-12-01' },
});

const cliTool = sample({
  id: 'bone-cli',
  name: 'sample/bone-cli',
  blurb: 'A command line tool with a pile of old compatibility code.',
  files: {
    'package.json': JSON.stringify({ name: 'bone-cli', bin: { bone: 'bin/cli.js' }, main: 'lib/index.js', dependencies: { handlebars: '4.5.0', request: '2.88.2', yargs: '^15.0.0' } }, null, 2),
    'bin/cli.js': "#!/usr/bin/env node\nconst { run } = require('../lib/index');\nrun(process.argv.slice(2));\n",
    'lib/index.js': "const generate = require('./commands/generate');\nexports.run = (args) => generate(args);\n",
    'lib/commands/generate.js': `// TODO: support yaml input\nmodule.exports = (args) => args.length;\n${filler('step', 430)}`,
    'lib/old-parser.js': "// HACK: kept for the 0.x config format\nexports.parse = (s) => JSON.parse(s);\n",
    'lib/compat/node8.js': "exports.isNode8 = process.version.startsWith('v8');\n",
    'lib/compat/index.js': "const { isNode8 } = require('./node8');\nexports.compat = isNode8;\n",
  },
  dates: { 'lib/commands/generate.js': '2020-03-22', 'lib/old-parser.js': '2018-07-14' },
});


const legacyTs = sample({
  id: 'legacy-ts',
  name: 'sample/legacy-ts',
  blurb: 'A TypeScript service that still calls util.isString and fs.F_OK.',
  files: {
    'package.json': JSON.stringify({ name: 'legacy-ts', main: 'dist/index.js', scripts: { build: 'tsc' }, dependencies: { lodash: '4.17.15' }, devDependencies: { '@types/node': '^20.0.0', typescript: '^5.4.0' } }, null, 2),
    'tsconfig.json': '{\n  "compilerOptions": { "strict": true, "outDir": "dist", "rootDir": "src", "module": "commonjs", "target": "es2020", "esModuleInterop": true, "types": ["node"] },\n  "include": ["src"]\n}\n',
    'src/index.ts': "import util from 'node:util';\nimport { describe } from './guards';\nimport { readable } from './files';\n\nexport function handle(input: unknown): string {\n  if (util.isString(input)) return input.trim();\n  if (util.isNumber(input)) return String(input + 1);\n  return describe(input);\n}\n\nexport { readable };\nexport const inspect = util.inspect;\n",
    'src/guards.ts': "import { isError, isFunction, isRegExp, inspect } from 'util';\n\nexport function describe(value: unknown): string {\n  if (isError(value)) return value.message;\n  if (isRegExp(value)) return `pattern ${value.source}`;\n  if (isFunction(value)) return 'function';\n  return inspect(value);\n}\n",
    'src/files.ts': "import * as fs from 'fs';\n\n// TODO: use fs.promises.access instead\nexport function readable(path: string): boolean {\n  try {\n    fs.accessSync(path, fs.F_OK | fs.R_OK);\n    return true;\n  } catch {\n    return false;\n  }\n}\n",
    'src/old-helpers.ts': "export const unused = (n: number): number => n * 2;\n",
    'src/index.test.ts': "import util from 'node:util';\nimport { handle } from './index';\nexport const ok = util.isString(handle('x'));\n",
  },
  dates: { 'src/files.ts': '2020-06-01' },
});

export const SAMPLES: readonly Sample[] = [expressApp, reactApp, cliTool, legacyTs];

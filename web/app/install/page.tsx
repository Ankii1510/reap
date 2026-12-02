import type { Metadata } from 'next';
import Link from 'next/link';
import { CopyBlock } from '@/components/CopyBlock';

export const metadata: Metadata = {
  title: 'Use Reap in your coding agent or desktop app',
  description: 'Install the Reap skills and the Reap MCP server in Kiro, Claude, Codex and the ChatGPT desktop app, or give your agent one link.',
};

const AGENT_PROMPT =
  'Read https://raw.githubusercontent.com/Ankii1510/reap/main/docs/INSTALL_FOR_AGENTS.md and follow it to install the Reap skill in this project. Then find the dead code in this project and show me the findings.';

const MCP_JSON = `{
  "mcpServers": {
    "reap": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/reap-mcp.mjs"]
    }
  }
}`;

const CODEX_ADD = 'codex mcp add reap -- node /ABSOLUTE/PATH/TO/reap-mcp.mjs';

const CODEX_TOML = `[mcp_servers.reap]
command = "node"
args = ["/ABSOLUTE/PATH/TO/reap-mcp.mjs"]`;

type Status = 'tested' | 'not tested';

function Tag({ status }: { status: Status }) {
  return (
    <span className={`ml-2 rounded-full border px-2 py-0.5 align-middle text-xs ${status === 'tested' ? 'border-alive text-alive' : 'border-warn text-warn'}`}>
      {status === 'tested' ? 'tested here' : 'not tested here'}
    </span>
  );
}

export default function InstallPage() {
  const card = 'rounded-2xl border border-edge bg-surface p-5';
  const code = 'font-mono text-text';
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:py-16">
      <header className="mb-10 text-center">
        <h1 className="necro-flicker font-display text-4xl leading-tight text-text sm:text-5xl">Use Reap in your own agent.</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-muted">
          Reap runs as skills, as an MCP server and as a plugin. Nothing needs an API key or Docker. The scan and the revive patch only read files.
        </p>
      </header>

      <section aria-labelledby="one-link" className={`${card} necro-pop`}>
        <h2 id="one-link" className="font-display text-xl text-text">
          The quick way: one prompt
        </h2>
        <p className="mt-2 text-sm text-muted">Paste this into a coding agent that can run commands (Kiro, Claude Code, the Codex app, Cursor and others). It reads one page and installs the skill itself.</p>
        <CopyBlock text={AGENT_PROMPT} label="Prompt for your agent" />
      </section>

      <section aria-labelledby="downloads" className={`${card} necro-pop mt-5`} style={{ '--i': 1 } as React.CSSProperties}>
        <h2 id="downloads" className="font-display text-xl text-text">
          Downloads
        </h2>
        <ul className="mt-3 space-y-2 text-sm">
          <li>
            <a className="font-semibold text-violet underline" href="/downloads/reap-skill.zip" download>
              reap-skill.zip
            </a>{' '}
            <span className="text-muted">Scan and Revive, for apps that take a skill as a ZIP.</span>
          </li>
          <li>
            <a className="font-semibold text-violet underline" href="/downloads/reap-verify-skill.zip" download>
              reap-verify-skill.zip
            </a>{' '}
            <span className="text-muted">Verify: revive a library and prove it still behaves the same. Runs the library&apos;s own tests on your machine.</span>
          </li>
          <li>
            <a className="font-semibold text-violet underline" href="/downloads/reap-mcp.mjs" download>
              reap-mcp.mjs
            </a>{' '}
            <span className="text-muted">The MCP server in one file. Needs only Node.js 18 or newer.</span>
          </li>
        </ul>
        <p className="mt-3 text-sm text-muted">
          Everything is also in the{' '}
          <a className="text-violet underline" href="https://github.com/Ankii1510/reap">
            repository
          </a>
          , under MIT.
        </p>
      </section>

      <div className="mt-8 space-y-5">
        <section aria-labelledby="kiro" className={card}>
          <h2 id="kiro" className="font-display text-xl text-text">
            Kiro
            <Tag status="tested" />
          </h2>
          <p className="mt-2 text-sm text-muted">
            In a terminal, in your project:
          </p>
          <CopyBlock text="npx skills add Ankii1510/reap --skill reap --agent kiro-cli -y" label="Kiro install command" />
          <p className="mt-3 text-sm text-muted">
            This copies the skill to <code className={code}>.kiro/skills/reap</code>. Then ask: &quot;find dead code in this project&quot;. For the whole bundle (skills, MCP server, steering), open Powers, choose Add Custom Power, then Import power from GitHub, and enter{' '}
            <code className={code}>https://github.com/Ankii1510/reap</code>. <Tag status="not tested" /> (the power import).
          </p>
        </section>

        <section aria-labelledby="claude" className={card}>
          <h2 id="claude" className="font-display text-xl text-text">
            Claude: desktop app and Claude Code
            <Tag status="not tested" />
          </h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-muted">
            <li>
              <strong className="text-text">Desktop app, with your own files (use the MCP server).</strong> Download <code className={code}>reap-mcp.mjs</code>. In the app open Settings, Developer, Edit Config, and add the server below with the real path, then restart the app. The tools{' '}
              <code className={code}>reap_scan</code>, <code className={code}>reap_revive</code> and <code className={code}>reap_checklist</code> then read folders on your computer.
            </li>
            <li>
              <strong className="text-text">Desktop app, skill upload.</strong> Customize, Skills, add a skill, and upload <code className={code}>reap-skill.zip</code>. Skills in the app chat usually run in Claude&apos;s own environment, which cannot see the folders on your computer, so for a local project use the MCP server or Claude Code.
            </li>
            <li>
              <strong className="text-text">Claude Code.</strong> <code className={code}>/plugin marketplace add Ankii1510/reap</code>, then <code className={code}>/plugin install reap@reap-marketplace</code>. Or run the Kiro command above with{' '}
              <code className={code}>--agent claude-code</code> (the agent name is not tested).
            </li>
          </ul>
          <CopyBlock text={MCP_JSON} label="MCP configuration" />
        </section>

        <section aria-labelledby="codex" className={card}>
          <h2 id="codex" className="font-display text-xl text-text">
            Codex and the ChatGPT desktop app
            <Tag status="not tested" />
          </h2>
          <p className="mt-2 text-sm text-muted">
            The Codex app (also reached from the ChatGPT desktop app), the Codex CLI and the IDE extension share one MCP setup and can start a local server. Download <code className={code}>reap-mcp.mjs</code>, then run:
          </p>
          <CopyBlock text={CODEX_ADD} label="Codex command" />
          <p className="mt-3 text-sm text-muted">
            Or in the app: Settings, MCP servers, Add server, STDIO, command <code className={code}>node</code>, argument the path of the file. Or edit <code className={code}>~/.codex/config.toml</code>:
          </p>
          <CopyBlock text={CODEX_TOML} label="Codex config" />
          <p className="mt-3 text-sm text-muted">
            Skills: <code className={code}>npx skills add Ankii1510/reap</code> and choose Codex from the list.
          </p>
        </section>

        <section aria-labelledby="others" className={card}>
          <h2 id="others" className="font-display text-xl text-text">
            Cursor, Gemini CLI and other agents
            <Tag status="not tested" />
          </h2>
          <p className="mt-2 text-sm text-muted">
            <code className={code}>npx skills add Ankii1510/reap</code> lists the three skills and the agents it can install them for. Any MCP client can use <code className={code}>reap-mcp.mjs</code> with the configuration above (the key under which a client expects it, such as <code className={code}>mcpServers</code>, varies).
          </p>
        </section>

        <section aria-labelledby="web" className={card}>
          <h2 id="web" className="font-display text-xl text-text">
            What cannot be installed
          </h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-muted">
            <li>
              <strong className="text-text">ChatGPT in the browser</strong> only connects to MCP servers that are public on the internet over HTTPS. Reap&apos;s server runs on your computer, so it cannot be added there. Use the desktop app, or{' '}
              <Link href="/reap" className="text-violet underline">
                scan in the browser
              </Link>
              .
            </li>
            <li>
              <strong className="text-text">Verify on this website.</strong> It needs Docker, which this site does not have. Run the <code className={code}>reap-verify</code> skill on your machine.
            </li>
          </ul>
        </section>
      </div>

      <section aria-labelledby="checked" className="mt-8 rounded-2xl border border-edge bg-surface2 p-5 text-sm leading-relaxed text-text">
        <h2 id="checked" className="font-display text-lg">
          What was checked
        </h2>
        <p className="mt-2 text-muted">
          Tested here: the one-line install into a Kiro project and running the script, the plain git copy, and the MCP server started from a copy of the file outside the repository and answering over stdio. Not tested: the steps inside the Claude, Codex and ChatGPT desktop apps, Cursor, and the power and plugin imports. Those follow each app&apos;s public documentation, and menu names change. If a step differs on your screen, trust the app.
        </p>
      </section>
    </div>
  );
}

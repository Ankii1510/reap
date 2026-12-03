import { Ghost } from './art';
import { CopyBlock } from './CopyBlock';

const REPO = 'https://github.com/Ankii1510/reap';

/** The Watch half of the home page. A site cannot run on a schedule or keep earlier scans, so it explains how to run Watch where that works. */
export function WatchCard() {
  return (
    <section aria-labelledby="watch-title" className="necro-pop rounded-3xl border-2 border-edge bg-surface p-6 sm:p-8">
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr] [&>*]:min-w-0">
        <div className="space-y-3 text-center lg:text-left">
          <Ghost className="necro-ghost mx-auto h-10 w-8 lg:mx-0" />
          <h2 id="watch-title" className="font-display text-2xl text-text">
            Watch
          </h2>
          <p className="text-muted">
            Old projects get older every week, and new vulnerable packages appear in them without anyone touching them. Watch scans a list of repositories each week with Reap, compares with the last scan, and tells you what is new and what got fixed.
          </p>
          <p className="text-sm text-muted">
            It needs a machine that stays on and remembers earlier scans, so it runs on yours: as a skill in your coding agent, or as an app inside Kiro Crew with a dashboard page and an agent that names the one thing to fix first. It only reads files.
          </p>
        </div>
        <div className="space-y-4 text-left text-sm text-text">
          <div>
            <p className="font-semibold">In Kiro or another coding agent</p>
            <CopyBlock text="npx skills add Ankii1510/reap --skill reap-watch --agent kiro-cli -y" label="Install command for the Watch skill" />
            <p className="mt-2 text-muted">
              Then ask: &quot;Use the reap-watch skill to watch psf/requests and tell me what to fix first.&quot; Other agents: leave out <code className="font-mono text-text">--agent kiro-cli</code>.
            </p>
          </div>
          <div>
            <p className="font-semibold">In Kiro Crew (an app, written by Kiro Crew)</p>
            <CopyBlock text="kirocrew app install https://github.com/Ankii1510/reap.git --ref main --subdirectory reap-watch/crew-app/reap-watch" label="Install command for the Watch app in Kiro Crew" />
            <p className="mt-2 text-muted">
              Then enable it in Apps, Library. Its page, Reap Watch, appears in the sidebar. Source and notes:{' '}
              <a className="text-violet underline" href={`${REPO}/tree/main/reap-watch`}>
                reap-watch in the repository
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

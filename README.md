<img src=".github/branding/tidal-swing-wave.png" alt="Tidal Swing wave" width="80" height="80">

# trailblazer-job-copilot

A local job-search copilot for Salesforce professionals. It reads the public job
boards of employers you choose, keeps the roles that fit your rules, scores
them against your own skills and facts, checks postings against the employer’s public ATS board and
that you are not over the employer's application limit, and queues them. Then
you apply on the employer's site yourself and mark the role as applied.

Node.js 20 or later. No dependencies, no API keys, no account.

## What it does

| Step | What happens | Where |
| --- | --- | --- |
| Discover | Reads Greenhouse, Lever and Ashby boards on your watchlist through the public APIs those boards publish for listing jobs. Keeps titles that match your keywords. | `src/boards.mjs` |
| Filter | Drops a role with a stated reason: excluded title, location outside your list, onsite or hybrid when you want remote, or posted pay that tops out under your floor. A posting with no pay listed is kept. | `src/filters.mjs` |
| Score | A deterministic 0-100 fit score. The same posting and profile always give the same score, and `why` explains every point (details below). | `src/score.mjs` |
| Verify | Confirms the posting is live on the employer's own board and the apply link goes to the ATS or to the employer. | `src/verify.mjs` |
| Limits | Holds a role when applying would go over the employer's limit. | `src/limits.mjs` |
| Queue | The roles that pass every step wait for you, best fit first, with the profile facts to lead with. | `src/queue.mjs` |
| Check | A grounding check for a resume or cover letter you tailored: every figure must come from your facts, and every bullet must cite fact ids. | `src/grounding.mjs` |
| Command center | One HTML page: tiles, what needs you, pipeline, company limits, all roles with search and filters, fit by role family, skill gaps, activity. | `src/dashboard.mjs`, `src/server.mjs` |

## Quickstart

```sh
git clone https://github.com/tidalswing/trailblazer-job-copilot.git && cd trailblazer-job-copilot
npm test

# Look at the command center with the fictional sample data
node bin/copilot.mjs dashboard --data examples/data
open examples/data/dashboard.html          # or xdg-open on Linux

# Make it yours (both files are git-ignored)
cp config/example.config.json config.local.json
cp examples/profile.example.json profile.local.json
#   in config.local.json set "profile": "profile.local.json"
#   edit the watchlist, keywords, pay floor and remote rule
#   in profile.local.json list your skills and your facts (F1, F2, ...)

node bin/copilot.mjs run --config config.local.json  # discover, filter, score, verify, queue
node bin/copilot.mjs serve --config config.local.json # live command center on http://127.0.0.1:8762
```

Run everything from the repository root. Paths in the config resolve from there.

### Commands

```
run                 read watchlist boards, filter, score, verify, apply limits, queue
list [status]       show jobs (default: queued)
add <url>           add a posting from a Greenhouse, Lever or Ashby link, or a careers page with gh_jid
applied <id>        mark a role applied, after you applied on the employer's site
track --company c --title t [--url u]
                    record an application made somewhere this tool does not read
skip <id>           drop a role from the queue
pause | resume      stop or restart discovery and queueing
dashboard [--out f] write the command center as one HTML file
serve [--port n]    live command center with buttons
check <draft.json> [--company name]
                    grounding check for a tailored resume or cover letter
```

`--config <file>` and `--data <dir>` work with every command.

## Configuration

`config/example.config.json` lists every setting:

- `watchlist`: `greenhouse:<board>`, `lever:<board>` or `ashby:<board>`. The board
  name is the part of the employer's job-board URL after the host, for example
  `job-boards.greenhouse.io/stripe` is `greenhouse:stripe`.
- `keywords`: a title must contain one of these, matched at word starts.
- `title_exclude`, `location_include`: regular expressions.
- `remote`: `remote_only`, `remote_or_hybrid` or `any`.
- `pay_floor`: compared with the highest figure in the posting's pay range.
- `min_score`: roles under this score stay scored and are not queued.
- `default_limit`, `company_limits`: see below.
- `score_hook`: optional path to your own scoring module (see below).

## How the score works

| Part | Points | Rule |
| --- | --- | --- |
| Skills | 45 | Share of your `skills` named in the posting. Eight matches earns full marks. |
| Facts | 15 | Facts whose key terms appear in the posting. Three matching facts earns full marks. The matching ids are shown as "lead with". |
| Seniority | 20 | Title level (associate, mid, senior, lead or principal, director, VP) compared with your `seniority` (`junior`, `mid`, `senior`, `lead`, `director` or `vp`): 20 for a match, 12 for one level off, 4 for two. |
| Workplace | 20 | Remote 20, hybrid 12, not stated 10, onsite 4. |

Salesforce terms that appear in a posting but not in your skills, such as CPQ,
OmniStudio or Marketing Cloud, are counted as gaps on the insights panel.

To use a model, set `score_hook` to a module like this:

```js
// my-scorer.mjs
export default async function ({ posting, profile, deterministic }) {
  // call any model you like; return a score from 0 to 100 and a reason
  return { score: 72, why: "..." };
}
```

If the hook throws or returns something other than a number from 0 to 100, the
deterministic score is used and the failure is written into `why`.

## How application limits work

Some employers limit how many roles one person can apply to. Salesforce's
postings, for example, state a limit of 3 applications within 12 months.
Applying past a limit like that can get every application from you ignored.
For each role, the first rule that matches sets the limit:

1. `company_limits` in your config, written as `"max/days"`, for example `"Salesforce": "3/365"`.
2. A limit stated in any posting you hold from that company. Phrases like "a
   maximum of 3 roles within 12 months", "no more than two applications in any
   6 months" and "up to 5 positions per year" are recognized.
3. `default_limit`, which is 3 per 30 days unless you change it.

Roles you have applied to and roles already in the queue both count, so the
queue never holds more than the limit allows. When roles compete, the best
fits are queued first. Held roles are checked again on every run and are
queued once the window has room.

Salesforce posts its jobs on Workday, which this tool does not read. To keep
the limit accurate, record those applications with `track`.

## How listing verification works

A role is queued only when all of these are true:

1. The posting is live right now on the employer's own Greenhouse, Lever or
   Ashby board.
2. The board's name matches the company name.
3. The apply link is https and on the ATS domain or the employer's own
   published careers host, or it is an employer careers page that embeds this
   exact job id from that board.

A posting that fails any of these is held with the reason, for example
`apply host jobs-aggregator.example is neither the ATS nor the employer's
published host`. This keeps reposted, scraped and look-alike listings out of
the queue.

## The live command center

`serve` binds to 127.0.0.1 only. Each launch creates a random token and puts
it in the page. A POST without that token, from another Origin, or with a Host
header other than the loopback address gets a 403, so a website you visit
cannot drive it. All posting text is HTML-escaped, links are only rendered
for https URLs, and the page sets a Content Security Policy that blocks
outside resources.

The buttons are Pause and Resume, Run search now, a scheduled search that runs
while the page is open, Add listing (paste a link), I applied, and Skip. There
is no button that applies to a job.

## Privacy

- Everything stays on your machine, in `data/` (git-ignored): postings, scores,
  statuses, activity.
- The only network traffic is read-only requests to the public Greenhouse,
  Lever and Ashby job-board APIs, plus, during verification, the employer
  careers page named in an apply link.
- Your profile never leaves the machine unless you set `score_hook` and your
  hook sends it somewhere.
- The example profile and sample data are fictional.

## Ethics

- It never fills in or submits an employer's application form. You apply on
  the employer's site yourself.
- It never bypasses bot checks, CAPTCHAs, logins or rate limits. It reads only
  the public APIs that job boards publish so postings can be listed elsewhere.
- It respects application limits that employers state, and holds a role
  rather than queue one over the limit.
- The grounding check exists so that a tailored resume or cover letter claims
  only what your own facts support.

## Known limits

- Workday, LinkedIn, Indeed and careers pages without one of the three supported
  ATS boards are not read. Use `track` to count those applications.
- Skill matching is literal. "LWC" and "Lightning Web Components" are separate
  skills unless you list both.
- The pay floor reads dollar figures only, and it compares against the top of
  the posted range.
- A stated limit is recognized only in the phrasings listed above. If you know a
  company's limit, put it in `company_limits`.
- The store is one JSON file per kind. It is fine for thousands of roles, not
  for millions, and it is not safe for two writers at once.

## How it fits with Quotient

This is a standalone personal job-search tool, separate from [Quotient](https://quotient.technology/)’s paid business workflows. It needs no Quotient account or integration, and you apply directly on the employer’s site.

## License

MIT. See LICENSE.

Explore the [Tidal Swing open-source library](https://github.com/tidalswing).

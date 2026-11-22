// Local JSON store. Everything the copilot knows lives in one data directory:
//   jobs.json      every posting seen, with its status and a timestamp per status
//   activity.json  a short log of what happened and when
//   state.json     pause flag
// Statuses: discovered -> filtered | scored -> queued | held -> applied | skipped.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const now = () => new Date().toISOString();

export function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8"));
}

// Write to a temp file, then rename, so a crash never leaves half a file.
export function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(`${file}.tmp`, file);
}

export function openStore(dir) {
  const f = (name) => path.join(dir, name);
  return {
    dir,
    jobs: () => readJson(f("jobs.json"), []),
    saveJobs: (jobs) => writeJson(f("jobs.json"), jobs),
    activity: () => readJson(f("activity.json"), []),
    log(summary, detail = "") {
      const acts = readJson(f("activity.json"), []);
      acts.push({ at: now(), summary, ...(detail ? { detail } : {}) });
      writeJson(f("activity.json"), acts.slice(-1000));
    },
    pauseState: () => readJson(f("state.json"), { paused: false }),
    setPaused(paused) {
      const v = { paused: Boolean(paused), at: now() };
      writeJson(f("state.json"), v);
      this.log(paused ? "Paused: run will not discover or queue roles" : "Resumed");
      return v;
    }
  };
}

// Move one job to a new status and stamp the time. `allowed` guards illegal moves.
export function setStatus(store, id, status, { allowed, reason } = {}) {
  const jobs = store.jobs();
  const j = jobs.find((x) => x.id === id);
  if (!j) return { ok: false, why: `no job ${id}` };
  if (allowed && !allowed.includes(j.status)) return { ok: false, why: `${id} is ${j.status}; expected ${allowed.join(" or ")}` };
  j.status = status;
  j[status] = now();
  if (reason !== undefined) j.reason = reason;
  store.saveJobs(jobs);
  return { ok: true, job: j };
}

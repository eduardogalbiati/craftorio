# Recorded events

The recorded events of each project and the global ones in `<workspace>/events/`, cleaned before they are saved (#1002).

## The events folder (#1002)

Files only, written by `packages/engine/domains/events/event-hub.js`. They are the only copy: the events are not in the
SQLite index, and nothing deletes or expires them. Nothing connects the hub to the engine yet (#1006).

| Event | Folder |
|---|---|
| Has a valid `scope.projectId` | `<workspace>/events/projects/<projectId>/` |
| Has no project | `<workspace>/events/global/` |
| No workspace is open | `~/.craftorio/events/<instanceId>/` |

- Each folder has `waits.jsonl` (kind `wait`) and `events.jsonl` (every other kind), one record of
  `packages/shared/event-record.js` per line. The first write creates them; reading creates nothing.
- The folder follows `scope.projectId`, never `scope.kind`. An event whose project id is not a plain folder name is
  kept as global, without the id. Removing a project leaves its events.

## Cleaning

It comes before the write queue, in the cause, evidence, correlation, actions and context, names of facts included:

- secrets (`scrub` of `packages/engine/domains/evidence/findings.js`);
- the home path becomes `~`, a Windows one also as Git Bash, WSL or Cygwin writes it (`/c/…`, `/mnt/c/…`); a link of any scheme loses user, password, query and fragment;
- a text the recorder cut loses its last word, which may be half a credential;
- outside a project's folder, `projectId`, `itemId` and `runId` are null and a path inside the workspace becomes
  `<workspace>`. A project's name typed as plain text is not detected: the code that records a global event leaves it out.

An event whose cleaning fails is kept without any of these texts, with `evidence.truncated` true.

## Writing and damaged lines

- Files are only added to, in whole lines. A failed write stays in memory for the next batch or flush, and the app log
  says so once until a batch works. When a disk that fills up takes a part of a batch, only the records not saved wait.
- A last line cut by a crash is left as it is and the next write starts on a new line. Reading skips a damaged line and
  counts it in `skipped`.
- An id saved twice (a retried write, the synchronous flush of a fatal exit) is read once, as last written.

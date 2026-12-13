// @ts-check
// Documents screen (#331, views/docs/docs.js): a plan's sign-off (design frame C5b). Before the click, at the plan's
// approval gate: the issues the accept will create (one per numbered step of `## Order of work`, titled
// "<item's title>: <step>" as the filer does, the PT translation's steps giving the Portuguese titles; a step that
// already names an issue or that the plan's Progress marks done files none; a plan without numbered steps files one
// issue named after the item), their labels (the ones write-doc's filer applies), the project's issue language, the epic they go under (the intent's existing epic first, else "new epic: <title>") and the roadmap stage (a
// new stage, the next open stage, or not on the roadmap now), with the accept's label naming the count and following
// the stage. After the accept: the issues created with their numbers, the epic's link, "In stage K of the Roadmap" and
// Open the Roadmap, or Put on the roadmap when they were left out; a failed placement shows its error and Try again
// (docs:plan-signoff, polled until write-doc's file_issues filed them, the run ended or 10 minutes passed). Kept by
// item and run; an accepted plan with no run on it shows its latest sign-off's done state (read from the engine).
// #369 an accepted plan with no run whose issues are still to create (opened from its Documents card) shows the
// preview in front too; with no run to answer, the editor's primary action (Create the issues) asks the Product Owner
// to file them with the preview's choices (request(o): the issues, their language, epic and roadmap stage).
// Pure part (Node and page): suggestEpic({ item, epics }), preview({ issues, language, epic, stage, roadmap }),
// done({ created, epic, stage }), steps({ source, translation, title }), stepName(step): a step's short name, as the
// issue's title carries it (fronts/plan/test/documents/docs-signoff-331.test.js).
// #376 frame C5b: the preview replaces the document's area (docs.js) under the heading "When you accept, these issues
// will be created", the review's score band over it ("score 9.7 · Ready to accept", scoreBand(score)),
// using the repository language first, then the issues setting and finally the interface language. Each row
// saying "will be created" / "will not be created: <why>" with the repository (preview's heading, repo
// and rows' status; repoName(url) → "owner/name"); between the accept and the done state, "Creating the issues…" with
// its progress and each row's state (creating({ issues, language, created })); the accept sends the execution mode
// the plan recommends (executionMode({ source, translation }) → 'together' by default, 'each' when it asks for separate PRs).
// Review of #376: a plan with nothing to create never shows the creating state; the poll stopping without the issues
// draws the page again; cancel(o) after a failed accept gives the preview back; replaces(o) says when the sign-off takes
// the document's place (the gate, the creating state, the done state of the open run; not the record's on reopen);
// the #369 request carries the plan's execution mode. The score's rule and words are DocModel's (scoreQuality).
// Page part: create(ctx) → { html(o), acceptLabel(o), choose(o), cancel(o), feedback(o, choice), click(el), filed(o), nothingToFile(o),
// render(o, textLeft, kept) (the box and the document's body), replaces(o, textLeft?, kept?), request(o), resume(o) (#569
// Try again at issues_blocked, whose gate stops the creating state: the record polled again) };
// ctx: { docs, render, error, showView, refresh?, repo?, later? } (refresh: the list read again once the issues were filed;
// repo: the project's repository URL; later: "Leave it for later" closes the editor).
// #568 the done state of issues off the Roadmap is the Roadmap step: its one main button "Put in stage N of the
// Roadmap" (N = the Roadmap's stages + 1, roadmapStage(o): docs:place-issues adds a new stage at the end) and the quiet
// "Leave it for later"; offRoadmap(o) says that step is still to do. failedHtml(message) says why the issues were not
// created and what to do (gh signed out in plain words, its raw message in a closed disclosure).
// The engine side: packages/engine/fronts/plan/channels/plan-signoff.js (docs:signoff-choose, docs:plan-signoff,
// docs:place-issues). Uses app.js globals (esc, t), DocModel and RoadmapModel; I18n and Platforms when loaded. Browser: window.DocsSignoff.
(function (root) {
  'use strict';

  const g = root;
  const ORDER = ['## Order of work', '## Ordem do trabalho'];
  const DEFAULT_LABELS = ['enhancement']; // the label write-doc's file_issues applies (workflows/write-doc.yaml)
  // #376 a plan's sentence about PRs (its English source or its pt-BR translation): one PR for all of it (ONE_PR and
  // FOR_ALL), a split into separate PRs (SPLIT: the PRs follow the parts of the work, "PR per/por <part>", "one PR
  // each", "each/cada <part> … PR", "separate PRs", "PRs separados"; "reviewed por two people" splits nothing), or the
  // one PR for all turned down (REJECT)
  const ONE_PR = /\b(?:one|a single)\s+(?:PR|pull request)\b|\bn?um\s+(?:PR\s+só|só\s+PR|único\s+PR|PR)\b/i;
  const FOR_ALL = /\b(?:for all|for everything|all (?:the )?steps|everything|the whole plan|todos|tudo|o plano inteiro)\b/i;
  const PR = String.raw`(?:PRs?|pull requests?)`;
  const SPLIT = new RegExp(String.raw`\b${PR}\s+(?:per|por|each|cada)\b|\b(?:each|cada)\s+\S+\s.*\b${PR}\b|\bseparate\s+${PR}\b|\b${PR}\s+separad`, 'i');
  const REJECT = /\b(?:rejected|not|instead of|alternative|avoid|rejeitad\w*|em vez de|alternativa|evitar)\b|(?:^|[^\p{L}])não(?![\p{L}])/iu;
  const POLL_MS = 1500;
  const POLL_MAX = 400; // 10 minutes: the merge and the filer's turn after the accept

  // ---- pure part ---------------------------------------------------------------------------------

  // the numbered steps (`1. …`, top level) of `## Order of work` (the rule of record-docs-step.js orderSteps)
  function orderSteps(text) {
    const lines = String(text ?? '').split('\n');
    const at = lines.findIndex((l) => ORDER.includes(l.trim()));
    if (at < 0) return [];
    const out = [];
    for (let i = at + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i]); i += 1) {
      const m = /^(\d+)[.)]\s+(.+?)\s*$/.exec(lines[i]);
      if (m) out.push(m[2].replace(/\.$/, ''));
    }
    return out;
  }

  // a step's short name, the issue title's part after "<item's title>: " (the rule write-doc's file_issues follows,
  // workflows/write-doc.yaml): its bold lead (`**CSV builder** (R2). Create …` → `CSV builder`), else its text up to
  // the first colon, dash, parenthesis or sentence end; Markdown marks dropped (emphasis, code, a link's text kept)
  function stepName(step) {
    const text = String(step ?? '').trim();
    const bold = /^(\*\*|__)(.+?)\1/.exec(text);
    const lead = bold ? bold[2] : text.split(/:\s|\s[—–-]\s|\s\(|\.\s/)[0];
    const plain = lead.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|[*`]/g, '').replace(/\s+/g, ' ');
    return plain.replace(/[.:;,]+$/, '').trim() || text;
  }

  // the steps the plan's Progress marks done (their numbers and names): the filer skips them
  function doneSteps(source) {
    const M = g.DocModel;
    const rows = source && M?.progressRows ? M.progressRows(String(source)).filter(M.rowDone) : [];
    return rows.map((r) => String(r.cells[0] || '').trim()).map((cell) => {
      const m = /^(\d+)[.)]?\s*(.*)$/.exec(cell);
      return { n: m ? Number(m[1]) : 0, name: (m ? m[2] : cell).replace(/\.$/, '').toLowerCase() };
    });
  }

  // the plan's issues: [{ titles: { en, 'pt-BR' }, labels, skip? }], titled "<item's title>: <step>" as write-doc's
  // filer titles them; a step naming an issue (#n) or marked done in the plan's Progress files none
  function steps({ source, translation, title }) {
    const en = orderSteps(source);
    const pt = orderSteps(translation);
    if (!en.length) return [{ titles: { en: title, 'pt-BR': title }, labels: DEFAULT_LABELS }];
    const done = doneSteps(source);
    const named = (s) => (title ? `${title}: ${stepName(s)}` : stepName(s)); // i18n-ignore
    return en.map((s, k) => {
      const ref = /#\d+\b/.exec(s);
      const finished = done.some((d) => d.n === k + 1 || (d.name && [s.toLowerCase(), stepName(s).toLowerCase()].includes(d.name)));
      let skip = null;
      if (ref) skip = t('docs.signoff_already', { ref: ref[0] });
      else if (finished) skip = t('docs.signoff_step_done');
      return { titles: { en: named(s), 'pt-BR': named(pt[k] || s) }, labels: DEFAULT_LABELS, ...(skip ? { skip } : {}) };
    });
  }

  // the epic the plan's issues go under: the intent's existing epic first, else a new one named after the item
  function suggestEpic({ item, epics }) {
    const ref = item?.issue ? g.DocModel.issueRef(item.issue) : null;
    const list = epics || [];
    const found = [ref?.epic?.number, ref?.number].map(Number).filter(Boolean).map((n) => list.find((e) => Number(e.number) === n)).find(Boolean);
    if (found) return { isNew: false, id: found.id || `#${found.number}`, number: Number(found.number), title: found.title, url: found.url };
    return { isNew: true, title: item?.title || item?.item || '' };
  }

  const epicRef = (e) => `#${e.number} · ${e.title}`; // i18n-ignore

  // the roadmap's stage options: a new stage, the next open stage after the current one (when there is one), none
  function stageOptions(roadmap, stage) {
    const M = g.RoadmapModel;
    const map = roadmap || { stages: [] };
    // an empty array of the roadmap's own realm (the caller's: a test's vm sandbox compares it with its own arrays)
    const opts = Array.isArray(map.stages) ? map.stages.slice(0, 0) : [];
    opts.push({ id: 'new', label: t('docs.signoff_stage_new', { n: M.stageCount(map) + 1 }) });
    const next = M.openStageAfterCurrent(map);
    if (next >= 0) opts.push({ id: 'next', label: t('docs.signoff_stage_next', { n: M.stageNumber(map, next) }) });
    opts.push({ id: 'none', label: t('docs.signoff_stage_none') });
    return opts.map((o) => ({ ...o, on: o.id === stage }));
  }

  // #566 one verb: "Approve the plan and create N issues" (the Roadmap is the next step, from the done state)
  function acceptText(count) {
    if (!count) return t('docs.signoff_accept');
    return t('docs.signoff_accept_create', { count });
  }

  // #376 the repository the issues go to, as "owner/name" (the platform adapters' parseRepoUrl in the page)
  function repoName(url) {
    const s = String(url ?? '').trim();
    if (!s) return '';
    const parsed = g.Platforms?.parseRepoUrl?.(s);
    if (parsed?.path) return parsed.path;
    return /[:/]([^/:]+\/[^/]+?)(?:\.git)?\/?$/.exec(s)?.[1] || '';
  }

  // #376 a step's row: its title in the chosen language, whether it will be created (a skipped one says why)
  const rowsOf = (issues, language) => (issues || []).map((s) => ({
    title: s.titles?.[language] || s.titles?.en || '', labels: s.labels || [], skipped: !!s.skip, skip: s.skip || '',
    status: s.skip ? t('docs.signoff_row_wont', { why: s.skip }) : t('docs.signoff_row_will'),
  }));

  function preview({ issues, language, epic, stage, roadmap, repo, repoLang }) {
    const rows = rowsOf(issues, repositoryLanguage(repoLang) || language);
    const count = rows.filter((r) => !r.skipped).length;
    const running = roadmap?.state === 'running';
    let stageNote = t('docs.signoff_note_none');
    if (stage !== 'none') stageNote = running ? t('docs.signoff_note_running') : t('docs.signoff_note_stage');
    return {
      count,
      heading: t('docs.signoff_heading'),
      repo: repoName(repo),
      rows,
      epicLabel: epic?.isNew === false ? epicRef(epic) : t('docs.signoff_epic_new', { title: epic?.title || '' }),
      stageOptions: stageOptions(roadmap, stage),
      stageNote,
      acceptLabel: acceptText(count),
    };
  }

  // #568 `next`: the stage the issues would go to (docs:place-issues puts them in a new stage at the end), named on the
  // Roadmap step's button ("Put in stage N of the Roadmap")
  function done({ created, epic, stage }, next = null) {
    const put = next ? t('docs.put_in_stage', { n: next }) : t('docs.signoff_put_on_roadmap');
    return {
      rows: (created || []).map((c) => ({ ref: `#${c.number}`, title: c.title || '', url: c.url || '' })),
      epicLabel: epic ? epicRef(epic) : '',
      epicUrl: epic?.url || '',
      where: stage ? t('docs.signoff_where', { n: stage.number }) : null,
      action: stage ? { id: 'open-roadmap', label: t('docs.signoff_open_roadmap') } : { id: 'put-on-roadmap', label: put },
    };
  }

  // #568 the plan's issues not created: why and what to do in plain words (role alert, signoff-failed); gh signed out
  // (SetupModel.ghSignedOut, the Usage screen's rule #410) says so, gh's own words behind a closed disclosure.
  // `said`: the message already says no issue was created (the issues_blocked gate's); no message (''): the
  // sentence without a reason
  function failedHtml(message, { said = false } = {}) {
    const raw = String(message ?? '').trim();
    const gh = !!window.SetupModel?.ghSignedOut(raw);
    let why = t('docs.issues_failed', { error: raw });
    if (gh) why = t('docs.issues_gh_signed_out');
    else if (said) why = raw;
    else if (!raw) why = t('docs.issues_failed_none');
    let todo = t(gh ? 'docs.issues_gh_sign_in' : 'docs.issues_failed_todo');
    if (!gh && !raw) todo = t('docs.issues_failed_none_todo');
    const details = gh ? `<details class="small docs-issues-failed-raw"><summary class="muted">${t('docs.signoff_details')}</summary><code>${esc(raw)}</code></details>` : '';
    return `<div class="docs-issues-failed" role="alert" data-testid="signoff-failed"><p class="small"><b>${esc(why)}</b> ${esc(todo)}</p>${details}</div>`; // i18n-ignore
  }

  // #376 between the accept and the issues created: the progress and each row's state (the skipped ones keep why)
  function creating({ issues, language, created }) {
    const rows = rowsOf(issues, language);
    const count = rows.filter((r) => !r.skipped).length;
    const made = Math.max(0, Math.min(count, Number(created) || 0));
    let k = -1;
    const stateOf = (r) => {
      if (r.skipped) return r.status;
      k += 1;
      if (k < made) return t('docs.signoff_row_created');
      return t(k === made ? 'docs.signoff_row_creating' : 'docs.signoff_row_queued');
    };
    return {
      heading: t('docs.signoff_creating'),
      count,
      created: made,
      progress: t('docs.signoff_progress', { created: made, count }),
      rows: rows.map((r) => ({ title: r.title, skipped: r.skipped, status: stateOf(r) })),
    };
  }

  // #376 the reviewer's score band: the quality and the verdict's words are DocModel's (scoreQuality, VERDICT_KEYS),
  // as the editor's verdict (docs-review.js)
  const quality = (score) => g.DocModel.scoreQuality(score);
  function scoreBand(score) {
    const q = quality(score);
    if (!q) return null;
    const shown = g.I18n?.formatNumber ? g.I18n.formatNumber(Number(score)) : String(score);
    const verdict = t(g.DocModel.VERDICT_KEYS[q]);
    return { score: shown, verdict, label: t('docs.signoff_score', { score: shown, verdict }) };
  }

  // #420 the repository's language (its .craftorio/project.yaml `language`, the project's manifest.language) as one
  // of the sign-off's languages: pt -> pt-BR, any other set one -> en (the plan's source); null when it sets none
  const repositoryLanguage = (tag) => (tag ? (/^pt(-|$)/i.test(String(tag)) ? 'pt-BR' : 'en') : null);

  // #376 the issues' language selected when the sign-off opens: an explicit setting, else the interface's;
  // #420 the repository's language first, whatever the person's choices
  function defaultLanguage(uiLang, settings, repoLang) {
    const repository = repositoryLanguage(repoLang);
    if (repository) return repository;
    const set = settings?.language?.issues;
    if (set === 'en' || set === 'pt-BR') return set;
    return /^pt/i.test(String(uiLang || '')) ? 'pt-BR' : 'en';
  }

  // #376 'together' by default (#331: one roadmap item, one run, one PR) and when the plan recommends one PR for all;
  // 'each' (one execution per issue) only when it splits the work into separate PRs or turns the one PR down. Read
  // sentence by sentence (a sentence ends at ".", ";" or a line break); a recommendation wins over a split elsewhere.
  const forAll = (s) => ONE_PR.test(s) && FOR_ALL.test(s);
  const recommendsOne = (s) => forAll(s) && !SPLIT.test(s) && !REJECT.test(s);
  const asksEach = (s) => SPLIT.test(s) || (forAll(s) && REJECT.test(s));
  /** @param {{ source?: string, translation?: string }} [plan] */
  function executionMode({ source, translation } = {}) {
    const sentences = [source, translation].flatMap((md) => String(md ?? '').split(/[.;\n]/));
    if (sentences.some(recommendsOne)) return 'together';
    return sentences.some(asksEach) ? 'each' : 'together';
  }

  // ---- page part ---------------------------------------------------------------------------------

  const labelsHtml = (labels) => labels.map((l) => `<span class="badge" data-testid="signoff-issue-label">${esc(l)}</span>`).join(''); // i18n-ignore

  // #376 C5b: the review's score band over the heading (none without a score)
  const scoreHtml = (score) => {
    const b = scoreBand(score);
    return b ? `<p class="docs-plan-signoff-score" data-testid="signoff-score" data-quality="${esc(quality(score))}">${esc(b.label)}</p>` : ''; // i18n-ignore
  };
  const repoHtml = (repo) => (repo ? `<span class="mono muted small docs-plan-signoff-repo" data-testid="signoff-row-repo" title="${esc(repo)}">${esc(repo)}</span>` : ''); // i18n-ignore
  const stateHtml = (r, extra = '') => `<span class="small docs-plan-signoff-state${r.skipped ? ' muted' : ''}${extra}" data-testid="signoff-row-state">${esc(r.status)}</span>`; // i18n-ignore


  // Stable across language changes and retries, including a response lost after the local write.
  const stepKey = (item, n) => '<!-- craftorio:plan:' + encodeURIComponent(item) + ':step:' + n + ' -->'; // i18n-ignore
  const localMatch = (backlog, key) => backlog?.issues?.find((issue) => issue.local && issue.body?.endsWith(key));
  const localOnly = (b, projectId) => (b?.local === true || b?.local?.noRemote === true) && b.projectId === projectId && !b.repo && Array.isArray(b.issues);

  // Keep continuation paragraphs (including acceptance checks) with their numbered step.
  function localTasks(o, language, rows) {
    const pt = language === 'pt-BR';
    const md = (pt ? o.data.translation : o.data.source)?.markdown || '';
    const parts = md.replace(/\r/g, '').split(/(?=^## )/m).slice(1);
    const order = parts.find((part) => ORDER.includes(part.split('\n')[0].trim()));
    const tasks = order?.split(/^\d+[.)]\s+/m).slice(1) || [];
    if (!tasks.length || tasks.length !== rows.length) return [];
    const context = parts.filter((part) => part !== order && !/^## (Progress|Progresso)\s*$/m.test(part));
    return rows.map((r, i) => {
      const key = stepKey(o.item, i + 1);
      const file = 'docs/work/' + o.item + (pt ? '/plan.pt-BR.md' : '/plan.md'); // i18n-ignore
      const ref = 'Plan · ' + (pt ? 'Ordem do trabalho' : 'Order of work') + ' · ' + (i + 1) + ' · `' + file + '`'; // i18n-ignore
      const body = [ref, tasks[i].trim(), ...context.map((part) => part.trim()), key].join('\n\n');
      return { ...r, body, key };
    });
  }

  function localPreview(o, st, v, title) {
    const tasks = localTasks(o, st.language, v.rows);
    const rows = v.rows.map((row, i) => {
      const issue = localMatch(st.backlog, stepKey(o.item, i + 1));
      return issue ? { ...row, title: issue.title, status: 'L-' + issue.number, created: true } : row; // i18n-ignore
    });
    const done = rows.every((r) => r.skipped || r.created);
    const view = issueList({ ...v, rows }, title, true, o.data, st.spec);
    const caption = done ? t('docs.plan_local_done') : t('docs.plan_local_intro');
    const hint = '<p role="status">' + esc(caption) + '</p>'; // i18n-ignore
    if (done) return hint + view + (rows.some((r) => r.created)
      ? '<button type="button" class="btn docs-issue-po" disabled>' + esc(t('docs.plan_po_next')) + '<small>' + esc(t('docs.plan_soon')) + '</small></button>' : ''); // i18n-ignore
    const error = !tasks.length ? t('docs.plan_local_missing') : st.localError;
    const label = st.localBusy ? t('docs.signoff_creating') : t('docs.plan_local_create');
    return hint + view + (error ? '<p role="alert">' + esc(error) + '</p>' : '') // i18n-ignore
      + '<button type="button" class="btn primary" data-docs-signoff-action="file-local"' + (st.localBusy || !tasks.length ? ' disabled' : '') + '>' + esc(label) + '</button>'; // i18n-ignore
  }

  function requirementTexts(spec) {
    const texts = new Map();
    const sources = [spec?.source, spec?.translation];
    if (g.I18n?.getLanguage?.() !== 'pt-BR') sources.reverse();
    for (const doc of sources) {
      const section = doc?.markdown?.split(/(?=^## )/m).find((part) => /^## (Requirements|Requisitos)\s*$/m.test(part));
      for (const line of section?.split('\n') || []) {
        const match = /^\s*(?:[-*] )?(R\d+)\.\s+(.+)/.exec(line.replace(/\*\*|`/g, ''));
        if (match) texts.set(match[1], match[2].trim());
      }
    }
    return texts;
  }

  function issueFacts(data) {
    const parts = (data.source?.markdown || data.translation?.markdown || '').split(/(?=^## )/m);
    const order = parts.find((part) => ORDER.includes(part.split('\n')[0].trim()));
    const files = parts.find((part) => /^## (Files that change|Arquivos que mudam)\s*$/m.test(part));
    const paths = new Set();
    for (const line of files?.split('\n') || []) {
      if (!/^\s*[-*] /.test(line)) continue;
      for (const match of line.matchAll(/`([^`\s]+)`/g)) {
        if (/\.[\w-]+$/.test(match[1])) paths.add(match[1]);
      }
    }
    const tasks = order?.split(/^\d+[.)]\s+/m).slice(1) || [];
    return { total: paths.size, tasks: tasks.map((task) => ({
      refs: [...new Set(task.match(/\bR\d+\b/g))],
      count: [...paths].filter((path) => task.includes('`' + path + '`')).length,
    })) };
  }

  function sizeHtml(count, refs) {
    const scope = Math.max(count, refs.length);
    if (!scope) return '';
    const size = scope >= 4 ? t('docs.plan_large') : scope >= 2 ? t('docs.plan_medium') : t('docs.plan_small');
    return `<span title="${esc(t('docs.plan_size_hint'))}">${esc(size)}</span>`;
  }

  function requirementHtml(ref, texts) {
    if (!texts.has(ref)) return esc(ref);
    const tip = esc(ref + ' · ' + texts.get(ref));
    return `<span tabindex="0" title="${tip}" aria-label="${tip}">${esc(ref)}</span>`;
  }

  // Shorten only the display title. Creation still uses the complete title, body and labels.
  function issueList(v, title, local, data, spec) {
    const texts = requirementTexts(spec);
    const { total, tasks } = issueFacts(data);
    const split = tasks.some((task) => task.count);
    const files = total ? t(total === 1 ? 'docs.plan_file' : 'docs.plan_files', { count: total }) : '';
    const prefix = title + ': ';
    const rows = v.rows.map((r, i) => {
      const name = r.title.startsWith(prefix) ? r.title.slice(prefix.length) : r.title;
      const refs = /\s+\((R\d+(?:\s*,\s*R\d+)*)\)$/.exec(name);
      const text = refs ? name.slice(0, refs.index) : name;
      const task = tasks[i];
      const codes = [...new Set([...(refs?.[1].match(/R\d+/g) || []), ...(task?.refs || [])])];
      const count = task?.count || 0;
      const detail = [sizeHtml(count, codes), count ? esc(t(count === 1 ? 'docs.plan_step_file' : 'docs.plan_step_files', { count })) : ''].filter(Boolean).join(' · ');
      const number = r.created ? r.status : String(i + 1).padStart(2, '0');
      return `<li class="docs-issue-line"${r.skipped ? '' : ' data-testid="signoff-issue"'}>
        <span class="docs-issue-number${r.created ? ' saved' : ''}">${esc(number)}</span>
        <span><span class="docs-issue-name" data-testid="signoff-issue-title" title="${esc(r.title)}">${esc(text)}</span>
          ${detail && !r.skipped ? `<small class="docs-issue-detail">${detail}</small>` : ''}</span>
        ${r.skipped ? stateHtml(r) : codes.length ? `<span class="docs-issue-refs">${codes.map((code) => requirementHtml(code, texts)).join(', ')}</span>` : ''}
      </li>`;
    });
    const destination = local ? title : v.epicLabel;
    return `<section class="docs-issue-list" data-testid="signoff-preview">
      <div class="docs-issue-group"><span class="muted small">${esc(t('docs.plan_epic'))}</span><b>${esc(destination)}</b>${repoHtml(v.repo)}
        ${files ? `<small class="docs-issue-detail">${esc(files)}${split ? '' : ' · ' + esc(t('docs.plan_no_split'))}</small>` : ''}</div>
      <ol>${rows.join('')}</ol>
    </section>`;
  }

  function previewHtml(v, score) {
    return `
      <section class="docs-plan-signoff" data-testid="signoff-preview" aria-label="${esc(t('docs.signoff_title'))}">
        ${scoreHtml(score)}
        <div class="docs-plan-signoff-head"><h2 class="docs-plan-signoff-heading">${esc(v.heading)}</h2></div>
        <div class="row docs-plan-signoff-line"><span class="muted small">${t('docs.signoff_epic')}</span><b data-testid="signoff-epic" title="${esc(v.epicLabel)}">${esc(v.epicLabel)}</b></div>
        <ol class="docs-plan-signoff-rows">${v.rows.map((r, k) => `
          <li class="docs-plan-signoff-row${r.skipped ? ' skipped' : ''}"${r.skipped ? '' : ' data-testid="signoff-issue"'}>
            <span class="mono muted small">${k + 1}</span><span class="docs-plan-signoff-title" data-testid="signoff-issue-title" title="${esc(r.title)}">${esc(r.title)}</span>
            ${r.skipped ? '' : labelsHtml(r.labels)}${repoHtml(v.repo)}${stateHtml(r)}
          </li>`).join('')}</ol>
      </section>`; // i18n-ignore
  }

  // #376 between the accept and the done state: "Creating the issues…", its progress bar and each row's state
  function creatingHtml(v, repo) {
    return `
      <section class="docs-plan-signoff" data-testid="signoff-creating" aria-label="${esc(t('docs.signoff_title'))}" aria-busy="true">
        <div class="docs-plan-signoff-head"><h2 class="docs-plan-signoff-heading">${esc(v.heading)}</h2><span class="muted small" data-testid="signoff-progress">${esc(v.progress)}</span></div>
        <div class="docs-plan-signoff-bar" role="progressbar" aria-label="${esc(v.heading)}" aria-valuemin="0" aria-valuemax="${v.count}" aria-valuenow="${v.created}"><span style="width:${v.count ? Math.round((100 * v.created) / v.count) : 0}%"></span></div>
        <ol class="docs-plan-signoff-rows">${v.rows.map((r, k) => `
          <li class="docs-plan-signoff-row${r.skipped ? ' skipped' : ''}">
            <span class="mono muted small">${k + 1}</span><span class="docs-plan-signoff-title" title="${esc(r.title)}">${esc(r.title)}</span>
            ${repoHtml(repo)}${stateHtml(r)}
          </li>`).join('')}</ol>
      </section>`; // i18n-ignore
  }

  // the done state; a failed placement shows what was done, the error and Try again (the epic once, the stage)
  // #568 the issues off the Roadmap: the Roadmap step, its one main button "Put in stage N of the Roadmap" (`next`) and
  // the quiet "Leave it for later" beside it
  function doneHtml(record, busy, next = null) {
    const v = done(record.result, next);
    const off = busy ? ' disabled' : '';
    const button = (a, testid, cls = 'btn sm') => `<button type="button" class="${cls}"${testid ? ` data-testid="${testid}"` : ''} data-docs-signoff-action="${a.id}"${off}>${esc(a.label)}</button>`; // i18n-ignore
    const epic = v.epicLabel ? `<span data-testid="signoff-epic"><a href="${esc(v.epicUrl || '#')}" target="_blank" rel="noreferrer">${esc(v.epicLabel)}</a></span>` : ''; // i18n-ignore
    const place = v.action.id === 'put-on-roadmap'
      ? `${button({ id: 'later', label: t('docs.roadmap_later') }, 'docs-roadmap-later', 'btn ghost')}${button(v.action, 'docs-put-in-stage', 'btn primary')}`
      : button(v.action); // i18n-ignore
    const line = record.error
      ? `<span class="small error" role="alert" data-testid="signoff-error">${esc(t('docs.signoff_error', { error: record.error }))}</span>${button({ id: 'retry', label: t('docs.signoff_retry') }, 'signoff-retry')}`
      : `<span class="muted small">· ${esc(v.where || t('docs.signoff_out'))}</span>${place}`; // i18n-ignore
    return `
      <section class="docs-plan-signoff" data-testid="signoff-done" aria-label="${esc(t('docs.signoff_title'))}">
        <div class="docs-plan-signoff-head"><b>${t('docs.signoff_done_title', { count: v.rows.length })}</b></div>
        <ol class="docs-plan-signoff-rows">${v.rows.map((r) => `
          <li class="docs-plan-signoff-row" data-testid="signoff-issue"><span class="docs-plan-signoff-title" title="${esc(r.title)}">${esc(r.title)}</span>
            ${r.url ? `<a class="mono" href="${esc(r.url)}" target="_blank" rel="noreferrer">${esc(r.ref)}</a>` : `<span class="mono">${esc(r.ref)}</span>`}</li>`).join('')}</ol>
        <div class="row docs-plan-signoff-line">${epic ? `<span class="muted small">${t('docs.signoff_epic_issues')}</span>${epic}` : ''}${line}</div>
      </section>`; // i18n-ignore
  }

  function create(ctx) {
    const { docs } = ctx;
    // the open plan's sign-off: its choices and what it read (epics, roadmap), by item; the record after the accept
    let s = null;
    let timer = null;
    // #376 Português for a pt-BR interface unless the settings name the issues' language;
    // #420 the repository's language (ctx.repoLanguage: the project's manifest.language) first
    const issuesLanguage = () => defaultLanguage(g.I18n?.getLanguage?.(), typeof state !== 'undefined' ? state.settings : null, ctx.repoLanguage?.()); // app.js's state
    // #366 the edit gate signs off too (it opens after the review)
    const isPlanGate = (o) => o?.doc === 'plan' && !!o.gate && !g.DocsPrimary.yesNoGate(o.gate);
    // #369 an accepted plan with no run on it whose issues are still to create (opened from its card): its sign-off
    // in front, the issues, epic and stage it would file (the editor's primary action creates them)
    function toCreate(o) {
      if (o?.doc !== 'plan' || o.gate || o.runId || o.starting || !g.DocModel.isAcceptedStatus('plan', o.data?.status)) return false;
      const it = docs.items.find((i) => i.item === o.item);
      return !!it && !(it.issues || []).length && !g.DocsPrimary.atLastStage(o, docs.items);
    }
    // A local/custom workflow may end at sign-off. An older run without a step list keeps the standard preview.
    function withoutFiling(o) {
      const steps = o.events?.find((event) => event.type === 'workflow.started')?.steps;
      return Array.isArray(steps) && steps.length > 0 && steps.every((step) => step.id && step.id !== 'file_issues');
    }
    const shown = (o) => !o.noIssueStep && (isPlanGate(o) || toCreate(o));

    // the latest sign-off of an accepted plan with no run on it (after a restart too): its done state
    // #568 and the Roadmap, whose stages name the one the issues would go to
    function readRecord(mine) {
      const roadmap = api.getRoadmap?.(docs.projectId).catch(() => null);
      api.planSignoff(docs.projectId, mine.item, null).then(async (rec) => {
        if (s !== mine || !rec?.result) return;
        mine.record = rec;
        mine.runId = rec.runId || null;
        mine.roadmap = mine.roadmap || (await roadmap) || null;
        if (s === mine) ctx.render();
      }).catch(() => { /* no record: nothing to show */ });
    }
    function loadRecord(o) {
      s = { item: o.item, openRun: null, runId: null, record: null, ready: false, preview: false };
      readRecord(s);
    }

    // the item's title as the list card and the editor's head show it (the open document's when the list has none)
    const titleOf = (o) => docs.items.find((i) => i.item === o.item)?.title || o.title || o.item;

    function load(o) {
      s = { localView: !o.runId && !ctx.repo?.() ? docs.open : null, item: o.item, openRun: o.runId || null, runId: null, language: issuesLanguage(), stage: 'none' /* #566 the Roadmap is its own step, after the issues */, epic: null, epics: [], roadmap: null, record: null, ready: false, preview: true };
      const mine = s;
      const it = { item: o.item, title: titleOf(o) };
      if (!o.runId) readRecord(mine); // #369 no run on it: a sign-off already done still shows its done state
      Promise.all([api.getBacklog(docs.projectId).catch(() => null), api.getRoadmap(docs.projectId).catch(() => null)]).then(([b, r]) => {
        if (s !== mine) return;
        s.backlog = b;
        s.epics = b?.epics || [];
        s.roadmap = r || { state: 'planned', stages: [] };
        s.epic = suggestEpic({ item: it, epics: s.epics });
        s.ready = true;
        ctx.render();
      });
    }

    // the sign-off's state for the open document; null when it has none
    // kept by item and run: another run's sign-off of the same plan starts afresh; once its run ended the done
    // state stays (read from the run's record when the screen opens the plan again)
    // #376 accepted on this run (choose) and the issues not there yet, the run still going: the creating state stays
    // once the gate is answered (docs.js clears o.gate, so the preview's own rule no longer holds)
    // (review of #376) the poll gave up (the run ended without the issues, or 10 minutes passed): no longer creating
    // #569 the run waiting at issues_blocked (nothing could be created) is not creating: its gate says why
    const creatingNow = (o) => !!(s?.runId && s.item === o?.item && !s.record?.result && !s.stopped && s.record?.live !== false && (!o.runId || s.runId === o.runId)
      && o?.gate?.step_id !== 'issues_blocked');
    function stateOf(o) {
      if (!o || o.doc !== 'plan') return null;
      const run = o.runId || null;
      // #369 the plan's data read since (its status): the preview of a plan to create replaces the record-only state
      const kept = s?.item === o.item && (!s.localView || s.localView === docs.open) && (s.openRun === run || (!run && s.record)) && (s.preview === shown(o) || !!s.record?.result);
      if (!kept && !creatingNow(o)) {
        if (shown(o)) load(o);
        else if (!run) loadRecord(o);
        else return null;
      }
      return s;
    }

    const issuesOf = (o) => steps({ source: o.data?.source?.markdown, translation: o.data?.translation?.markdown, title: titleOf(o) });
    function current(o) {
      const st = stateOf(o);
      if (!st?.ready || !shown(o)) return null;
      return preview({ issues: issuesOf(o), language: st.language, epic: st.epic, stage: st.stage, roadmap: st.roadmap, repo: ctx.repo?.(), repoLang: ctx.repoLanguage?.() });
    }

    function html(o) {
      const st = stateOf(o);
      if (st?.record?.result) return doneHtml(st.record, st.busy, roadmapStage(o));
      if (st && creatingNow(o)) { // #376 accepted, the issues on their way: never an empty area
        const v = creating({ issues: issuesOf(o), language: st.language, created: st.record?.filed?.length || 0 });
        return creatingHtml(v, repoName(ctx.repo?.()));
      }
      if (o.showPlanIssues && st && !st.specRequested && api.readDoc) {
        st.specRequested = true;
        api.readDoc(docs.projectId, o.item, 'spec', null).then((spec) => {
          if (st !== s || !spec) return;
          st.spec = spec;
          ctx.render();
        }).catch(() => {}); // A missing Spec leaves plain references.
      }
      const v = current(o);
      if (!v) return '';
      if (!o.showPlanIssues) return previewHtml(v, o.score);
      if (!ctx.repo?.()) return localOnly(st.backlog, docs.projectId) ? localPreview(o, st, v, titleOf(o)) : '<p role="alert">' + esc(t('docs.plan_local_unknown')) + '</p>'; // i18n-ignore
      return issueList({ ...v, epicLabel: st.epic?.isNew ? st.epic.title : v.epicLabel }, titleOf(o), false, o.data, st.spec)
        + '<button type="button" class="btn primary" data-docs-primary="issues">' + esc(t('docs.plan_ask_po')) + '</button>'; // i18n-ignore
    }

    // the record read again until file_issues filed the issues (or failed placing them); stops when the run
    // ended without them (merge refused, run stopped, nothing filed) or after POLL_MAX reads
    // (review of #376) stopping without them draws the page again: the creating state gives way to what is left
    function poll(tries = 0) {
      clearTimeout(timer);
      const mine = s;
      if (!mine?.runId || mine.record?.result) return;
      if (tries >= POLL_MAX) { mine.stopped = true; ctx.render(); return; }
      timer = setTimeout(async () => {
        if (s !== mine) return;
        try { mine.record = await api.planSignoff(docs.projectId, mine.item, mine.runId); } catch { /* read again */ }
        if (s !== mine) return;
        if (mine.record?.result) {
          ctx.render();
          ctx.refresh?.(); // the list reads the filed issues (docs:list), the card stops offering to create them
        } else if (mine.record?.live !== false) poll(tries + 1);
        else { mine.stopped = true; ctx.render(); }
      }, POLL_MS);
    }

    // before the accept: the choices kept in the run's folder, the issues' language for the filer
    async function choose(o) {
      const st = stateOf(o);
      if (!st?.ready || !o.runId) return null;
      const epic = st.epic?.isNew === false ? { id: st.epic.id } : { title: st.epic?.title || titleOf(o) };
      const execution = executionMode({ source: o.data?.source?.markdown, translation: o.data?.translation?.markdown }); // #376
      const count = current(o)?.count || 0; // read before: the sign-off is the preview until the accept
      await api.choosePlanSignoff(o.runId, { epic, stage: st.stage, language: st.language, execution });
      st.runId = o.runId;
      st.stopped = !count; // (review of #376) nothing to create: no "Creating the issues… 0 of 0"
      if (count) poll();
      return st.language;
    }

    // #569 "Try again" at issues_blocked: the issues are on their way again, the record read again
    function resume(o) {
      if (!s || s.item !== o?.item || s.runId !== o?.runId || s.record?.result) return;
      s.stopped = false;
      poll();
    }

    // (review of #376) the accept failed after the choices were sent (acceptDoc or resolveApproval, docs.js): the gate
    // comes back, and with it the preview, never "Creating the issues…"
    function cancel(o) {
      if (!s || s.item !== o?.item || s.record?.result) return;
      clearTimeout(timer);
      s.runId = null;
      s.stopped = false;
    }

    // #376 the sign-off takes the document's place at the plan's gate, while its issues are created and once they are
    // on the run still open; the done state read from the record on reopen leaves the accepted plan readable. At an
    // open gate (approval or edit, not the merge's yes/no) only once nothing is left on the text: textLeft(o) (docs.js)
    function replaces(o, textLeft, kept) {
      const st = stateOf(o);
      if (!st || kept?.(o)) return false; // (review of #376) the writer's drawer or the read-only original (#332) keep the document
      if (st.record?.result) return !!o?.runId;
      if (!creatingNow(o) && !current(o)) return false;
      const gate = o.gate;
      if (!gate || !textLeft || o.answering || g.DocsPrimary?.yesNoGate(gate)) return true; // the accept on its way: creating
      return !textLeft(o);
    }

    // #376 frame C5b: the sign-off (preview, creating, done) into its box, the document's body hidden while it replaces it
    function render(o, textLeft, kept, inline = false) {
      const out = inline || (o.noIssueStep && o.runId) ? '' : html(o);
      const box = $('#docs-signoff-box');
      if (box) { box.innerHTML = out; box.hidden = !out; }
      const body = $('#docs-editor-body');
      if (body) body.hidden = !!out && replaces(o, textLeft, kept);
    }

    // the accept's feedback to the run: the issues' language resolved for this project (write-doc's file_issues reads it)
    const feedback = (o, choice) => (choice === 'accept' && s?.runId && s.runId === o?.runId ? `issues_language: ${s.language}` : ''); // i18n-ignore

    // Open the Roadmap; Put on the roadmap (issues left out); Try again (a failed placement); #568 Leave it for later
    // (ctx.later: the editor closes, nothing placed; the same button when the plan is opened again)
    async function act(id) {
      if (id === 'open-roadmap') return ctx.showView('roadmap');
      if (id === 'later') return ctx.later?.();
      const mine = s;
      if (!['put-on-roadmap', 'retry'].includes(id) || !mine?.runId || mine.busy) return undefined;
      mine.busy = true;
      ctx.render();
      try {
        mine.record = await api.placePlanOnRoadmap(docs.projectId, mine.runId);
        ctx.refresh?.(); // the card's Roadmap place
      } catch (e) { ctx.error(errMsg(e)); }
      mine.busy = false;
      return ctx.render();
    }

    // #369 with no run to answer (an accepted plan opened from its card), the Product Owner's request that files what
    // the preview shows: its issues, their language, their epic and the roadmap stage chosen there; '' when there is
    // nothing to ask (every step already names an issue or is done, or another document opened meanwhile); null when
    // the document is not such a plan. Clicked before the preview loaded (epics and roadmap unread), it asks nothing:
    // the user files what the preview shows once it is there, never the spec's request nor an unseen epic
    function request(o) {
      if (!toCreate(o)) return null;
      const st = stateOf(o);
      const v = current(o);
      if (!v?.count || st.record?.result) return '';
      const file = o.data?.source?.file ? ` ${o.data.source.file}` : '';
      const issues = v.rows.filter((r) => !r.skipped).map((r, k) => `${k + 1}. ${r.title} (labels: ${r.labels.join(', ')})`).join('\n');
      const epic = st.epic?.isNew === false ? `the existing epic ${epicRef(st.epic)}` : `a new epic named "${st.epic?.title || titleOf(o)}"`;
      const language = st.language === 'pt-BR' ? 'Portuguese (Brazil)' : 'English';
      const where = { new: 'put them in a new stage at the end of the Roadmap', next: 'put them in the next open stage of the Roadmap', none: 'do not put them on the roadmap now' }[st.stage] || '';
      // (review of #376) the execution mode the plan recommends, as the gate's accept sends it
      const execution = executionMode({ source: o.data?.source?.markdown, translation: o.data?.translation?.markdown });
      const how = execution === 'together' ? 'one roadmap item holding all the issues (one PR for all)' : 'one roadmap item per issue';
      return [
        `Create the issues of the accepted plan${file}, one per step still to do, under ${epic}:`,
        issues,
        `Write them in ${language} (issues_language: ${st.language}).`,
        `Roadmap (stage: ${st.stage}): ${where}.`,
        `Execution (execution: ${execution}): ${how}.`,
      ].join('\n');
    }


    async function createLocal(o) {
      const mine = s;
      const id = docs.projectId;
      if (!o?.showPlanIssues || !toCreate(o) || ctx.repo?.() || mine.localBusy) return;
      const tasks = localTasks(o, mine.language, current(o)?.rows || []);
      const valid = () => s === mine && docs.open === o && docs.projectId === id && toCreate(o) && !ctx.repo?.();
      const write = async () => {
        for (const task of tasks) {
          if (task.skipped) continue;
          const b = await api.getBacklog(id);
          const project = (await api.listProjects()).find((p) => p.id === id);
          if (!project || project.repo || !localOnly(b, id) || !valid()) throw Error();
          mine.backlog = b;
          if (localMatch(b, task.key)) continue;
          mine.backlog = await api.createBacklogIssue(id, task.title, task.body, task.labels);
          if (!localMatch(mine.backlog, task.key)) throw Error();
          if (valid()) ctx.render();
        }
      };
      mine.localBusy = true;
      mine.localError = '';
      ctx.render();
      try {
        const locks = g.navigator?.locks;
        if (locks) await locks.request('plan-local:' + id + ':' + o.item, write);
        else await write();
      } catch {
        mine.localError = t('docs.plan_local_retry');
      } finally {
        mine.localBusy = false;
        if (s === mine) ctx.render();
      }
    }

    // a click of the sign-off; true when it was one
    function click(el) {
      if (!s) return false;
      const action = el('[data-docs-signoff-action]');
      if (!action) return false;
      if (action.dataset.docsSignoffAction === 'file-local') createLocal(docs.open);
      else act(action.dataset.docsSignoffAction);
      return true;
    }

    // #331 the open plan's issues were filed at its sign-off (its done state): the editor offers no "Create the issues"
    const filed = (o) => !!(o?.doc === 'plan' && s?.item === o.item && s.record?.result?.created?.length);
    // #568 filed and off the Roadmap: its Roadmap step is still to do
    const offRoadmap = (o) => filed(o) && s.record.result.stage == null;
    // #568 the stage docs:place-issues would put them in (a new one at the end: the stages + 1); null before the Roadmap is read
    const roadmapStage = (o) => (s?.item === o?.item && s.roadmap ? g.RoadmapModel.stageCount(s.roadmap) + 1 : null);
    // #568 the preview read and nothing left to create (every step names its issue, e.g. filed by the Product Owner
    // after a failed run): a failure recalled from that run is over. False before the preview is read
    const nothingToFile = (o) => { const v = current(o); return !!v && !v.count; };

    return {
      withoutFiling,
      acceptLabel: (o) => current(o)?.acceptLabel || null,
      cancel,
      choose,
      click,
      creatingNow,
      feedback,
      filed,
      html,
      nothingToFile,
      offRoadmap,
      render,
      replaces,
      request,
      resume,
    };
  }

  g.DocsSignoff = {
    create,
    creating,
    defaultLanguage,
    done,
    executionMode,
    failedHtml,
    preview,
    repoName,
    scoreBand,
    stepName,
    steps,
    suggestEpic,
  };
})(typeof window !== 'undefined' ? window : globalThis);

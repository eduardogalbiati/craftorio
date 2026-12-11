// @ts-check
// #595: the project import's rules as data (part of #594), read by import-rules.js; plain values, no code.
// Transcribed from craftorio-docs assets/issues/project-import/regras.json (version 2, the approved one), in English:
// its facts, questions, options, rules and reasons, with ids in English (the map below), plus what the owner decided
// that the file lacks (#595): the `online` fact and the `delivery` question, and "merging alone" discouraged, never
// locked, with no tests. The approved file's screen texts (`variantes`, `linha`, `como`, `desenho`) and its way-of-
// working names (`jeitos`) are the screens' (#594), not here.
// - FACT_VALUES: the facts the rules read and their values; `from` names a list of onboarding-model.js (PROFILE.tests,
//   PROFILE.ci), `extra` adds values that list lacks; `data: true` marks a name (a branch), not a kind: the check
//   samples it but does not go through it. regras.json → here: pasta → folder (nao → none, com-remoto → with-remote,
//   sem-remoto → local-only), remoto → remote, podeEnviar → canPush, historico → history, pessoas → people,
//   entrada → landing, develop → testBranch, testeAr → testBranchPublishes, previa → previews, releases →
//   releaseBranches, testes → tests (nenhum → none, poucos → few, tem → unit, tem-e2e → unit+e2e), ci (nenhum → none,
//   versao → release, pr → pr+release), publica → mainPublishes, versoes → versions (avulsas → manual, marcos →
//   milestone, cada-mudanca → per-merge, data-fixa → train), rc, publicaNaTag → tagPublishes, delicadas → sensitive.
// - IMPOSSIBLE: regras.json's `impossivel`, the fact combinations that do not happen (the check skips them).
// - DATA: regras.json's `dadosPadrao`, the names a reason shows when the facts do not give them ({main}, {test}, …).
// - EXAMPLE_NAMES: the DATA names that are only example data (a file, a day, the platform): a reason never states
//   them; a reason that names one the facts did not give is said by its `general` text instead.
// - QUESTIONS: in the order they are asked (regras.json's `perguntas`, the owner's and the settings' ones in between),
//   each { id, text, options | optionsFrom, asked?, appear?, notAskedWhen?, optionAppear?, recommend, hiddenReason?,
//   discouraged?, setting? }:
//   - text: the question as asked, its {name} and [a|b] as in a reason (the screens fill them);
//   - a `when` (regras.json's `se`): { <fact>: [values], '@<question>': [options] }, all must hold; null in a list
//     stands for an unknown fact; an '@' answer is the person's own, else the recommended option;
//   - appear (`aparece`): when the question exists for the project, else hidden; hiddenReason, why not ([{ when?,
//     reason }], the first that holds); asked (`pergunta`): it has its own screen, notAskedWhen (`menosSe`) when not;
//   - optionAppear: { <option>: { when, reason } }, when an option exists for the project (else unavailable, with
//     the reason); a rule's `unavailable` (`esconde`) does the same for the options it lists;
//   - recommend (`regras`): [{ when?, option | fromFact | fromAnswer | fromData, reason, unavailable? }], the first
//     that holds and gives a value wins, the last has no `when` (always an answer); a reason's {name} is a DATA name
//     or {value}, [a|b] is a for one person and b for a team (the `changes` answer);
//   - discouraged: [{ when, option, reason }]: an option kept, with one sentence against it (never removed);
//   - a reason naming an EXAMPLE_NAMES name has a `general` text, said when the facts do not give that name;
//   - setting: the project setting the answer becomes (`auto_merge.enabled` maps yes/no to true/false);
//   - answersOf: { <option>: { <question>: <option> } }, the other answers a setting's value reads back as.
// - SAFE: regras.json's `seguro`: with no tests, no combination recommends these options.
// Browser: window.ImportRulesData; Node: module.exports.
(function (root) {
  'use strict';

  const FACT_VALUES = {
    baseBranch: { values: ['main', 'develop'], data: true },
    canPush: { values: ['yes', 'no'] },
    ci: { from: 'PROFILE.ci' },
    folder: { values: ['none', 'with-remote', 'local-only'] },
    history: { values: ['yes', 'empty'] },
    landing: { values: ['direct', 'reviewed'] },
    mainPublishes: { values: ['nothing', 'test', 'customers'] },
    online: { values: [false, true] },
    people: { values: ['one', 'many'] },
    previews: { values: ['no', 'yes'] },
    rc: { values: ['no', 'yes'] },
    releaseBranch: { values: ['main', 'production'], data: true },
    releaseBranches: { values: ['no', 'yes'] },
    remote: { values: ['platform', 'other', 'none'] },
    sensitive: { values: ['none', 'found'] },
    tagPublishes: { values: ['no', 'yes'] },
    testBranch: { values: ['no', 'yes'] },
    testBranchPublishes: { values: ['nothing', 'environment'] },
    tests: { from: 'PROFILE.tests', extra: ['few', 'none'] },
    versions: { values: ['none', 'manual', 'milestone', 'per-merge', 'train'] },
  };

  const IMPOSSIBLE = [
    { when: { folder: ['with-remote'], remote: ['none'] }, because: 'a folder that is on GitHub has somewhere to live' },
    { when: { folder: ['local-only'], remote: ['platform', 'other'] }, because: 'a folder only on this computer is on no server' },
    { when: { remote: ['other', 'none'], canPush: ['no'] }, because: 'the permission is only read on GitHub and GitLab' },
    { when: { history: ['empty'], people: ['many'] }, because: 'with no history there is no way to see several people' },
    { when: { history: ['empty'], landing: ['reviewed'] }, because: 'with no history there is no reviewed change' },
    { when: { history: ['empty'], versions: ['manual', 'milestone', 'per-merge', 'train'] }, because: 'with no history there is no published version' },
    { when: { versions: ['none'], rc: ['yes'] }, because: 'a test version is a version' },
    { when: { ci: ['none'], mainPublishes: ['test', 'customers'] }, because: 'the automation is what publishes' },
    { when: { ci: ['none'], tagPublishes: ['yes'] }, because: 'the automation is what publishes' },
    { when: { ci: ['none'], versions: ['milestone', 'per-merge', 'train'] }, because: 'these rhythms are read from the automation' },
    { when: { testBranch: ['no'], testBranchPublishes: ['environment'] }, because: 'with no test branch, nothing is published from it' },
    { when: { ci: ['none'], testBranchPublishes: ['environment'] }, because: 'the automation is what publishes' },
    { when: { remote: ['other', 'none'], previews: ['yes'] }, because: 'an environment per pull request only exists on GitHub and GitLab' },
    { when: { testBranch: ['no'], releaseBranches: ['yes'] }, because: 'a release/ branch is born from the test branch' },
    { when: { history: ['empty'], releaseBranches: ['yes'] }, because: 'with no history there is no release/ branch' },
    { when: { history: ['empty'], testBranch: ['yes'] }, because: 'with no history there is no way to see where changes go' },
  ];

  const DATA = {
    ciName: 'GitHub Actions',
    day: 'Friday',
    file: '.github/workflows/deploy.yml',
    main: 'main',
    n: 'several',
    next: '1.4.0',
    platform: 'GitHub',
    previewFile: 'vercel.json',
    repo: 'the repository',
    test: 'develop',
    testFile: '.github/workflows/deploy-test.yml',
  };

  const EXAMPLE_NAMES = [
    'ciName',
    'day',
    'file',
    'next',
    'platform',
    'previewFile',
    'testFile',
  ];

  const ALONE_OR_TEAM = ['local', 'remote'];
  const TESTS = ['unit', 'unit+e2e'];

  const QUESTIONS = [
    {
      id: 'source',
      text: 'This folder is the {repo} repository, on {platform}',
      options: ['repository', 'folder'],
      asked: true,
      appear: { folder: ['with-remote'] },
      hiddenReason: [
        {
          reason: 'Only a folder that is on {platform} is asked where the project comes from.',
          general: 'Only a folder that is on GitHub or GitLab is asked where the project comes from.',
        },
      ],
      recommend: [
        { when: { folder: ['with-remote'] }, option: 'repository', reason: 'Because the folder is a copy of it, and that is where the project lives.' },
        { when: { folder: ['local-only'] }, option: 'folder', reason: 'This folder only exists on this computer.' },
        { option: 'repository', reason: 'You chose the repository.' },
      ],
    },
    {
      id: 'tasks',
      text: 'Where the tasks are',
      options: ['platform', 'local'],
      recommend: [
        { when: { remote: ['platform'], '@source': ['repository'] }, option: 'platform', reason: 'The project lives on {platform}.', general: 'The project lives on GitHub or GitLab.' },
        { option: 'local', reason: 'With neither GitHub nor GitLab, there is nowhere to create issues.' },
      ],
    },
    {
      // regras.json `como`: sozinho → local, time → remote, fork → fork
      id: 'changes',
      text: 'Do you work alone or in a team?',
      optionsFrom: 'PROFILE.mode',
      asked: true,
      setting: 'mode',
      optionAppear: { fork: { when: { canPush: ['no'] }, reason: 'Only for a project you cannot push to.' } },
      recommend: [
        {
          when: { remote: ['platform'], canPush: ['no'], '@source': ['repository'] },
          option: 'fork',
          unavailable: ['remote'],
          reason: 'You cannot push to {repo}.',
        },
        {
          when: { folder: ['with-remote'], '@source': ['folder'] },
          option: 'local',
          unavailable: ['remote', 'fork'],
          reason: 'Because you chose to use only the folder: without {platform}, there is no pull request.',
          general: 'Because you chose to use only the folder: without GitHub or GitLab, there is no pull request.',
        },
        {
          when: { remote: ['none'] },
          option: 'local',
          unavailable: ['remote', 'fork'],
          reason: 'The project only exists on this computer, and there is no pull request there.',
        },
        {
          when: { remote: ['other'] },
          option: 'local',
          unavailable: ['remote', 'fork'],
          reason: 'Outside GitHub and GitLab, there is no pull request.',
        },
        { when: { history: ['empty'] }, option: 'local', reason: 'The project has no history yet. You can change it later.' },
        { when: { people: ['many'], landing: ['reviewed'] }, option: 'remote', reason: 'I saw {n} people, and changes enter through pull requests.' },
        { when: { people: ['many'] }, option: 'remote', reason: 'I saw {n} people changing the code. With the AI, someone should approve first.' },
        { option: 'local', reason: 'I only saw you changing this project.' },
      ],
    },
    {
      id: 'test_environment',
      text: '[Do you|Does your team] have a test environment?',
      options: ['branch', 'preview', 'local', 'none'],
      asked: true,
      // #595 (owner): a project that is not online is asked how people receive a new version instead
      appear: { '@changes': ALONE_OR_TEAM, online: [true, null] },
      hiddenReason: [
        { when: { online: [false] }, reason: 'A project that is not online is asked how people receive a new version instead.' },
        { reason: 'You contribute from outside: the original project decides how changes are tried.' },
      ],
      optionAppear: {
        preview: { when: { remote: ['platform'], '@source': ['repository'] }, reason: 'Only a project on GitHub or GitLab has an environment per pull request.' },
      },
      recommend: [
        {
          when: { testBranch: ['yes'], testBranchPublishes: ['environment'] },
          option: 'branch',
          reason: 'I saw in `{testFile}` that `{test}` updates the test environment.',
          general: 'I saw in the CI files that `{test}` updates the test environment.',
        },
        {
          when: { previews: ['yes'], '@source': ['repository'] },
          option: 'preview',
          reason: 'I saw `{previewFile}`: each pull request gets an address to test.',
          general: 'I saw a preview setup: each pull request gets an address to test.',
        },
        {
          when: { testBranch: ['no'], mainPublishes: ['test'] },
          option: 'branch',
          reason: 'I saw in `{file}` that `{main}` updates a test environment.',
          general: 'I saw in the CI files that `{main}` updates a test environment.',
        },
        { when: { testBranch: ['yes'] }, option: 'local', reason: 'Changes land on `{test}`, and I found nothing that publishes it.' },
        {
          when: { mainPublishes: ['customers'] },
          option: 'none',
          reason: 'I saw in `{file}` that `{main}` goes straight to customers.',
          general: 'I saw in the CI files that `{main}` goes straight to customers.',
        },
        { option: 'none', reason: 'I found no test environment in this project.' },
      ],
    },
    {
      // #595 (owner), not in regras.json: asked in place of the test environment
      id: 'delivery',
      text: 'How do people receive a new version?',
      options: ['registry', 'store', 'download'],
      asked: true,
      // an unknown `online` counts as online: the test environment is asked, not this
      appear: { online: [false] },
      hiddenReason: [{ reason: 'A project that is online is asked about its test environment instead.' }],
      recommend: [
        { option: 'registry', reason: 'A project that is not online, like a library, usually reaches people through a package registry.' },
      ],
    },
    {
      // regras.json {main}: the production branch, by its real name
      id: 'production_branch',
      text: 'Which branch is production?',
      setting: 'releaseBranch',
      recommend: [
        { fromFact: 'releaseBranch', reason: 'The analysis found `{value}` as the branch that goes to production.' },
        { fromData: 'main', reason: 'Nothing else is known, so `{value}` is production.' },
      ],
    },
    {
      // regras.json {cai}: where a ready change lands, the test branch when there is one, else production
      id: 'work_branch',
      text: 'Which branch does a ready change land on?',
      setting: 'baseBranch',
      recommend: [
        { fromFact: 'baseBranch', reason: 'The analysis found `{value}` as the branch the work goes to.' },
        {
          when: { testBranch: ['yes'], '@test_environment': ['branch', 'local'] },
          fromData: 'test',
          reason: 'A ready change lands on the test branch, `{value}`.',
        },
        { fromAnswer: 'production_branch', reason: 'With no test branch, a ready change lands on production, `{value}`.' },
      ],
    },
    {
      // regras.json `quando`: decidir → decide, marco → milestone, cada → each, data → date
      id: 'when_release',
      text: 'When [do you|does your team] publish?',
      options: ['decide', 'milestone', 'each', 'date'],
      asked: true,
      notAskedWhen: [{ versions: ['none'], mainPublishes: ['nothing'] }, { '@test_environment': ['local'] }],
      appear: { '@changes': ALONE_OR_TEAM },
      hiddenReason: [{ reason: 'You contribute from outside: the original project decides when a version goes out.' }],
      optionAppear: {
        milestone: { when: { '@test_environment': ['preview', 'local', 'none'] }, reason: 'With a test environment, a version is what is on test going up.' },
        each: { when: { '@test_environment': ['branch', 'preview', 'none'] }, reason: 'Changes are tried on the computer first, so they do not go out one by one.' },
      },
      recommend: [
        { when: { versions: ['per-merge'], tests: ['none'] }, option: 'decide', reason: 'The project publishes on each change, but it has no tests.' },
        { when: { versions: ['per-merge'], '@test_environment': ['local'] }, option: 'decide', reason: 'Because [you test|your team tests] on the computer before publishing.' },
        { when: { versions: ['per-merge'] }, option: 'each', reason: 'It is how the project already does it.' },
        {
          when: { versions: ['train'] },
          option: 'date',
          reason: 'The last versions always went out on {day}.',
          general: 'The last versions always went out on the same day of the week.',
        },
        { when: { versions: ['milestone'], '@test_environment': ['preview', 'local', 'none'] }, option: 'milestone', reason: 'The project already does it this way.' },
        { option: 'decide', reason: 'Nothing goes to customers unless [you ask|someone asks].' },
      ],
    },
    {
      // regras.json `sobe`: direto → direct, release → release-branch
      id: 'promote',
      text: 'How does `{test}` reach `{main}`?',
      options: ['direct', 'release-branch'],
      appear: { '@changes': ['remote'], '@test_environment': ['branch', 'local'], testBranch: ['yes'] },
      hiddenReason: [{ reason: 'Only a team with a test branch is asked how it reaches production.' }],
      recommend: [
        {
          when: { releaseBranches: ['yes'], '@changes': ['remote'], '@test_environment': ['branch', 'local'] },
          option: 'release-branch',
          reason: 'The history has `release/` branches.',
        },
        { option: 'direct', reason: 'It is the simplest path, and I saw no `release/` branches in the history.' },
      ],
    },
    {
      // regras.json `rc`: ligada → on, desligada → off
      id: 'release_candidate',
      text: 'Publish a test version before the final one?',
      options: ['on', 'off'],
      appear: { '@changes': ALONE_OR_TEAM, '@when_release': ['decide', 'milestone', 'date'] },
      hiddenReason: [{ reason: 'Each change is already published, or the original project decides.' }],
      recommend: [
        { when: { '@when_release': ['each'] }, option: 'off', reason: 'Each change is already published.' },
        { when: { rc: ['yes'] }, option: 'on', reason: 'The project already publishes test versions before the final one.' },
        {
          when: { '@test_environment': ['none'], mainPublishes: ['customers'] },
          option: 'on',
          reason: 'Because there is no test environment, and `{main}` goes straight to customers.',
        },
        { option: 'off', reason: 'For most projects, the final version is enough.' },
      ],
    },
    {
      // not in regras.json as a question: the project's release style (onboarding-model.js CHOICES.release), said in
      // one line from the answers above ("its path is not asked, it follows from the answers", intent R9)
      id: 'release',
      text: 'How a version goes out',
      optionsFrom: 'release_styles',
      setting: 'release',
      answersOf: {
        'per-merge': { when_release: 'each' },
        'rc-stable': { release_candidate: 'on' },
        train: { when_release: 'date' },
      },
      recommend: [
        { when: { '@release_candidate': ['on'] }, option: 'rc-stable', reason: 'A test version goes out first, then the same version as final.' },
        { when: { '@when_release': ['each'] }, option: 'per-merge', reason: 'Each change that enters `{main}` goes out.' },
        { when: { '@when_release': ['date'] }, option: 'train', reason: 'A version goes out on a fixed date, with what is ready.' },
        { option: 'milestone', reason: 'A version goes out when its milestone closes or when [you ask|someone asks].' },
      ],
    },
    {
      // regras.json `publicador`: automacao → automation, ia → ai
      id: 'publisher',
      text: 'Who publishes the version?',
      options: ['automation', 'ai'],
      appear: { tagPublishes: ['yes'], '@changes': ALONE_OR_TEAM },
      hiddenReason: [{ reason: 'I found nothing that publishes a version on a tag.' }],
      recommend: [
        { when: { tagPublishes: ['yes'] }, option: 'automation', reason: 'I found the job that runs when a tag is created.' },
        { option: 'ai', reason: 'I found nothing that publishes a version by itself.' },
      ],
    },
    {
      // regras.json `ordem`: antes → before, depois → after, sem → without
      id: 'test_order',
      text: 'Do the tests come before or after the code?',
      options: ['before', 'after', 'without'],
      optionAppear: { without: { when: { tests: ['none'] }, reason: 'Only a project with no tests can go on without them.' } },
      recommend: [
        { when: { tests: ['unit+e2e'] }, option: 'before', reason: 'The project has tests that use it as a person would.' },
        { when: { tests: ['none'] }, option: 'after', reason: 'I found no tests. This way they start to exist, with each change.' },
        { when: { tests: ['few'] }, option: 'after', reason: 'The project has few tests. This way each change brings its own.' },
        { option: 'after', reason: 'It is the fastest, and the tests come with each change.' },
      ],
    },
    {
      // regras.json `cuidado`: marcadas → marked, nenhuma → none
      id: 'ask_first',
      text: 'Where does the AI not change anything without talking to [you|your team] first?',
      options: ['marked', 'none'],
      setting: 'ask_first',
      appear: { sensitive: ['found'] },
      hiddenReason: [{ reason: 'I found no payments, login or database in this project.' }],
      recommend: [
        { when: { sensitive: ['found'] }, option: 'marked', reason: 'I found these parts in the code.' },
        { option: 'none', reason: 'I found no payments, login or database in this project.' },
      ],
    },
    {
      // regras.json `envio`: computador → no, remoto → yes (push_after_merge, a Local project only)
      id: 'push',
      text: 'When a change is ready, where does it go?',
      options: ['no', 'yes'],
      setting: 'push_after_merge',
      appear: { '@changes': ['local'], remote: ['platform', 'other'], '@source': ['repository'] },
      hiddenReason: [{ reason: 'Only one person working alone on a project with a server pushes after the merge.' }],
      recommend: [
        { when: { tests: ['none'] }, option: 'no', reason: 'Because the project has no tests: worth looking before the push.' },
        { when: { '@test_environment': ['branch', 'local'], testBranch: ['yes'] }, option: 'yes', reason: 'Because it lands on `{test}`, which is for testing.' },
        { when: { mainPublishes: ['customers'] }, option: 'no', reason: 'Because what enters `{main}` goes straight to customers.' },
        { when: { mainPublishes: ['nothing'] }, option: 'yes', reason: 'Because `{main}` publishes nothing by itself, and there are tests.' },
        { option: 'no', reason: 'To start with. You can turn it on later.' },
      ],
    },
    {
      // regras.json `decide`: mostra → no, duvida and segue → yes (only auto_merge on or off exists, engine-gaps 2.3)
      id: 'ai_merge',
      text: 'May the AI merge by itself?',
      options: ['no', 'yes'],
      asked: true,
      setting: 'auto_merge.enabled',
      optionAppear: { yes: { when: { '@changes': ALONE_OR_TEAM }, reason: 'You contribute from outside: whoever maintains the project merges.' } },
      recommend: [
        { when: { '@changes': ['fork'] }, option: 'no', reason: 'Because you contribute from outside: whoever maintains the project merges.' },
        { when: { tests: ['none'] }, option: 'no', reason: 'Because the project has no tests: only [you check|your team checks] each change.' },
        { when: { '@test_environment': ['none'], mainPublishes: ['customers'] }, option: 'no', reason: 'Because what enters `{main}` already goes to customers.' },
        { when: { tests: ['few'] }, option: 'no', reason: 'Because the project has few tests: worth looking first.' },
        {
          when: { '@changes': ['remote'], ci: ['pr+release'], tests: TESTS },
          option: 'yes',
          reason: 'Because there are tests, the CI runs on each pull request and someone on the team approves.',
        },
        {
          when: { '@changes': ['local'], '@test_environment': ['branch', 'local'], testBranch: ['yes'], tests: TESTS },
          option: 'yes',
          reason: 'Because there are tests, and the change lands on `{test}`, which is for testing.',
        },
        { option: 'no', reason: 'To start with. You can let it do more later.' },
      ],
      // #595 (owner): with no tests the AI may still merge alone when the person chooses it, said in one sentence,
      // never locked
      discouraged: [
        { when: { tests: ['none'] }, option: 'yes', reason: 'With no tests, nothing checks a change the AI merges by itself, but you may still choose it.' },
        { when: { '@test_order': ['without'] }, option: 'yes', reason: 'With no tests, nothing checks a change the AI merges by itself, but you may still choose it.' },
      ],
    },
  ];

  const SAFE = {
    noTests: [{ tests: ['none'] }, { '@test_order': ['without'] }],
    forbidden: { ai_merge: ['yes'], push: ['yes'], when_release: ['each'] },
  };

  const api = {
    DATA,
    EXAMPLE_NAMES,
    FACT_VALUES,
    IMPOSSIBLE,
    QUESTIONS,
    SAFE,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ImportRulesData = api;
})(typeof window !== 'undefined' ? window : globalThis);

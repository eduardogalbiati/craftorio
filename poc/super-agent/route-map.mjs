// Static leads from the measured revision, never a list of mandatory tests.
import {execFileSync} from 'node:child_process';
import {readFileSync, lstatSync} from 'node:fs';
import { fileURLToPath } from 'node:url';
import {posix as p} from 'node:path';
const code = /\.[cm]?[jt]sx?$/;
const safe = /^[\w./-]+$/;
const testFile = /(?:^|\/)(?:test|tests|__tests__)\//;
const literal = /(?:\brequire\s*\(\s*|\bimport\s*(?:\(\s*)?|\bfrom\s*)['"](\.[^'"]+)['"]/g;
function targets(text,file,expected) {
  const found=new Set();
  for (const [,rel] of text.matchAll(literal)) {
    const name=p.join(p.dirname(file),rel);
    for (const suffix of ['', '.js','.mjs','.cjs','.ts','/index.js','/index.ts']) {
      if(expected.has(name+suffix))found.add(name+suffix);
    }
  }
  return [...found];
}
export function routeMap(expectedFiles) {
  const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8',maxBuffer:16<<20}).split('\0').filter(f=>safe.test(f)).sort();
  const existing=new Set(tracked);
  const expected=new Set(expectedFiles.filter(f=>existing.has(f)&&safe.test(f)));
  const fragments=new Set([...expected].filter(f=>/^fragments\/[^/]+\.ya?ml$/.test(f)).map(f=>p.parse(f).name));
  const flows=new Set([...expected].filter(f=>/^workflows\/[^/]+\.ya?ml$/.test(f)));
  const direct=[],includes=[],ranked=[];
  let skipped=0;
  function read(f) {
    const stat=lstatSync(f);
    if (!stat.isFile()||stat.size>512000){skipped++;return ''}
    return readFileSync(f,'utf8');
  }
  for (const f of tracked.filter(f=>/^workflows\/[^/]+\.ya?ml$/.test(f))) {
    const refs=new Set([...read(f).matchAll(/^\s*(?:-\s*)?fragment:\s*['"]?([\w-]+)/gm)].map(m=>m[1]));
    for (const name of fragments) if(refs.has(name)){flows.add(f);includes.push([name,f])}
  }
  for (const f of tracked.filter(f=>code.test(f))) {
    const text=read(f);
    const hits=targets(text,f,expected);
    if(!testFile.test(f)){
      for(const hit of hits)direct.push([hit,f]);
      continue;
    }
    const fragment=[...fragments].find(name=>text.includes('fragments/'+name+'.yaml') || text.includes('fragment: '+name));
    const flow=[...flows].find(name=>text.includes(p.basename(name)));
    if(!hits.length&&!fragment&&!flow)continue;
    const route=/\b(?:ci_status|failure_class|ci_failed|pr_monitor|failure_evidence|infra_output)\b/.test(text);
    const mock=/\b(?:mockSequences|mock|WorkflowRun)\b/.test(text);
    const selected=[...flows].some(name=>expected.has(name)&&text.includes(p.basename(name)));
    const boundary=route&&/['"]infra['"]|no check started|checks that never start/.test(text);
    const weight=(boundary?6:0)+(selected?2:0)+(fragment?8:0)+(flow?3:0)+(hits.length?4:0)+(route?8:0)+(mock?4:0);
    const why=[fragment,flow&&p.basename(flow),hits[0]&&p.basename(hits[0]),route&&'CI route',mock&&'mock'].filter(Boolean);
    ranked.push({f,weight,why});
  }
  ranked.sort((a,b)=>b.weight-a.weight||(a.f<b.f?-1:1));
  const lines=['### Impact leads (tracked files, static matches only; verify the route)'];
  function add(label,list,max,format) {
    lines.push('- '+label+' ('+list.length+'): '+(list.slice(0,max).map(format).join(', ')||'none found')+(list.length>max?' …':''));
  }
  add('Direct relative imports',direct,6,([target,f])=>f+' → '+p.basename(target));
  for(const name of fragments)add('Workflows using '+name,includes.filter(([n])=>n===name),16,([,f])=>f);
  add('Candidate tests',ranked,10,t=>t.f+' ('+t.why.join(', ')+')');
  if(skipped) lines.push('- Skipped large or non-regular files: '+skipped);
  // Leave room for the existing cap, complexity, registry and base findings.
  const budget=3200;
  const kept=[];
  for(const line of lines) {
    if(kept.join(' ').length+line.length>budget){kept.push('- More matches omitted. Inspect the remaining consumers.');break}
    kept.push(line);
  }
  return kept.join('\n');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(routeMap(JSON.parse(readFileSync(0,"utf8"))));

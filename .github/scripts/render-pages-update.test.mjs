import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { renderPagesUpdate } from './render-pages-update.mjs';
import { renderUpdate, syncSite } from './sync-site-release.mjs';
const root=new URL('./fixtures/multipage/',import.meta.url);
const names=['index.html','releases.html','access.html','README.md','release.json'];
const pages=Object.fromEntries(await Promise.all(names.map(async path=>[path,await readFile(new URL('public/'+path,root),'utf8')])));
const current=JSON.parse(pages['release.json']);
const future={...current,version:'0.1.0-beta.33',tag:'v0.1.0-beta.33',publishedAt:'2026-12-07T12:00:00Z',releaseUrl:current.releaseUrl.replace('beta.32','beta.33'),installer:{...current.installer,name:current.installer.name.replace('beta.32','beta.33'),url:current.installer.url.replaceAll('beta.32','beta.33'),sha256:'b'.repeat(64)},checksumsUrl:current.checksumsUrl.replace('beta.32','beta.33')};
const nextHistory={schema:1,checkedAt:'2026-12-07T12:00:00Z',releases:[{version:future.version,tag:future.tag,publishedAt:future.publishedAt,url:future.releaseUrl,title:'Synthetic next release',summary:'Local fixture only'}]};
test('legacy pure renderUpdate source and three-file contract are preserved',async()=>{
  const original=await readFile(new URL('./fixtures/legacy-sync-site-release.mjs',import.meta.url),'utf8');
  const match=original.match(/export function renderUpdate\([\s\S]*?\n}\n/)[0].replace(/^export /,'');
  assert.equal(renderUpdate.toString().replace(/\r\n/g,'\n'),match.replace(/\r\n/g,'\n').trim());
  const html=await readFile(new URL('baseline/index.html',root),'utf8');
  const result=renderUpdate(html,pages['README.md'],future,current);
  assert.deepEqual(result.files.map(file=>file.path),['index.html','README.md','release.json']);
});
test('current version is byte-idempotent on all five update targets',()=>{
  for(const file of renderPagesUpdate(pages,current,current).files)assert.equal(file.content,pages[file.path],file.path);
});
test('next release updates real download, checksum, README and access consistently',()=>{
  const files=Object.fromEntries(renderPagesUpdate(pages,future,current,'2026-12-07T12:00:00Z').files.map(file=>[file.path,file.content]));
  assert.ok(files['releases.html'].includes(future.installer.url));assert.ok(files['releases.html'].includes(future.installer.sha256));
  assert.ok(files['README.md'].includes(future.releaseUrl));assert.equal(JSON.parse(files['release.json']).version,future.version);
  assert.ok(files['access.html'].includes('data-current-release href="'+future.releaseUrl));
  assert.ok(files['releases.html'].includes('Что нужно для запуска?'));assert.ok(!files['access.html'].includes('Что нужно для запуска?'));
  assert.ok(files['index.html'].includes('releases.html#download'));assert.ok(files['index.html'].includes('Пример beta.31'));
});
test('same-version artifact replacement and template mismatch fail before producing files',()=>{
  assert.throws(()=>renderPagesUpdate(pages,{...current,installer:{...current.installer,sha256:'0'.repeat(64)}},current));
  assert.throws(()=>renderPagesUpdate({...pages,'access.html':pages['access.html'].replace('data-current-release','unknown-current-release')},future,current));
});
test('older event skips every page and stable release changes homepage status',()=>{
  assert.equal(renderPagesUpdate(pages,{...future,version:'0.1.0-beta.31'},current).skipped,'older-release');
  const stable={...future,version:'0.1.0',tag:'v0.1.0',prerelease:false};
  assert.match(renderPagesUpdate(pages,stable,current).files[0].content,/Публичный выпуск для Windows x64/);
});
function apiMock(conflict=false){
  const calls=[];const hash=text=>createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');
  const tree=names.map(path=>({path,type:'blob',mode:'100644',sha:hash(pages[path])}));
  return {calls,requestSite:async(path,token,body,method='GET')=>{
    calls.push({path,body,method});
    if(path==='git/ref/heads/main')return{object:{sha:'head'}};
    if(path==='git/commits/head')return{tree:{sha:'tree'}};
    if(path==='git/trees/tree')return{tree};
    if(path.startsWith('git/blobs/')){const f=tree.find(x=>path==='git/blobs/'+x.sha);assert.ok(f);return{encoding:'base64',content:Buffer.from(pages[f.path]).toString('base64')};}
    if(path==='git/trees'&&method==='POST')return{sha:'new-tree'};
    if(path==='git/commits'&&method==='POST')return{sha:'new-head'};
    if(path==='git/refs/heads/main'&&method==='PATCH'){if(conflict)throw Error('HTTP 422');return{};}
    throw Error('Unexpected mocked API path '+path);
  }};
}
test('local sync stages multi-page data and history in one fast-forward commit',async()=>{
  const mock=apiMock();
  const result=await syncSite({tag:future.tag,token:'synthetic',requestSite:mock.requestSite,getRelease:async()=>future,getHistory:async()=>nextHistory});
  assert.equal(result.history,'updated');assert.equal(result.commit,'new-head');
  const writes=mock.calls.filter(x=>x.method!=='GET');assert.deepEqual(writes.map(x=>x.path),['git/trees','git/commits','git/refs/heads/main']);
  assert.equal(writes[2].body.force,false);assert.deepEqual(writes[1].body.parents,['head']);
  assert.ok(writes[0].body.tree.find(x=>x.path==='releases.html').content.includes('Synthetic next release'));
  assert.ok(writes[0].body.tree.find(x=>x.path==='access.html').content.includes(future.releaseUrl));
});
test('history API failure retains saved history and concurrent change rejects publication',async()=>{
  const mock=apiMock();const oldHistory=pages['releases.html'].match(/<!-- release-history:start -->[\s\S]*?<!-- release-history:end -->/)[0];
  const result=await syncSite({tag:future.tag,dryRun:true,requestSite:mock.requestSite,getRelease:async()=>future,getHistory:async()=>{throw Error('HTTP 429');}});
  assert.equal(result.history,'retained');assert.ok(result.files.find(x=>x.path==='releases.html').content.includes(oldHistory));
  assert.ok(mock.calls.every(x=>x.method==='GET'));
  const conflict=apiMock(true);await assert.rejects(syncSite({tag:future.tag,token:'synthetic',requestSite:conflict.requestSite,getRelease:async()=>future,getHistory:async()=>nextHistory}),/422/);
});

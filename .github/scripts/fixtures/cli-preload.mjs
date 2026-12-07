// Offline fixture for the actual CLI process. No real network or repository writes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const version='0.1.0-beta.34',tag='v'+version,name=`Aether_${version}_x64-setup.exe`;
const base=`https://github.com/AlexMercer1337/aether-releases/releases/download/${tag}/`;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const artifacts={
 [name]:Buffer.from('MZ synthetic CLI fixture; never executed'),
 [name+'.sig']:Buffer.from('synthetic-signature\n'),
 'latest.json':Buffer.from(JSON.stringify({version,platforms:{'windows-x86_64':{url:base+name,signature:'synthetic-signature'}}})),
 'release-notes.md':Buffer.from('# CLI fixture\n\n- Verified synthetic change\n'),
};
artifacts['SHA256SUMS.txt']=Buffer.from(Object.entries(artifacts).map(([key,value])=>`${digest(value)}  ${key}`).join('\n')+'\n');
const release={tag_name:tag,html_url:`https://github.com/AlexMercer1337/aether-releases/releases/tag/${tag}`,draft:false,prerelease:true,published_at:'2026-12-07T00:03:56Z',body:'## CLI fixture\n- Verified synthetic change',assets:Object.entries(artifacts).map(([key,value])=>({name:key,size:value.length,state:'uploaded',digest:'sha256:'+digest(value),browser_download_url:base+key}))};
const fixtureRoot=process.env.AETHER_CLI_TEST_FIXTURE_DIR?pathToFileURL(resolve(process.env.AETHER_CLI_TEST_FIXTURE_DIR)+'/'):new URL('./multipage/public/',import.meta.url);
const names=['index.html','releases.html','access.html','README.md','release.json'];
const blobs=new Map(),tree=[];
for(const path of names){const bytes=await readFile(new URL(path,fixtureRoot));const sha=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');tree.push({path,mode:'100644',type:'blob',sha});blobs.set(sha,bytes);}
const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
globalThis.fetch=async(input,options={})=>{
 assert.equal(options.method||'GET','GET','The offline CLI fixture must never write');
 const url=String(input);
 if(url===`https://api.github.com/repos/AlexMercer1337/aether-releases/releases/tags/${tag}`)return json(release);
 if(url===`https://api.github.com/repos/AlexMercer1337/aether-releases/releases?per_page=30`)return json([release]);
 if(url.startsWith(base)){const key=decodeURIComponent(url.slice(base.length));assert.ok(Object.hasOwn(artifacts,key),'Unexpected artifact');return new Response(process.env.AETHER_CLI_TEST_CORRUPT==='1'&&key===name?Buffer.from('corrupt'):artifacts[key],{status:200});}
 const site='https://api.github.com/repos/AlexMercer1337/aether-site/';
 if(url===site+'git/ref/heads/main')return json({object:{sha:'fixture-head'}});
 if(url===site+'git/commits/fixture-head')return json({tree:{sha:'fixture-tree'}});
 if(url===site+'git/trees/fixture-tree')return json({tree});
 if(url.startsWith(site+'git/blobs/')){const bytes=blobs.get(url.slice((site+'git/blobs/').length));assert.ok(bytes,'Unexpected site blob');return json({encoding:'base64',content:bytes.toString('base64')});}
 throw Error('Unexpected offline CLI request');
};

import {spawnSync} from 'node:child_process';
import {ConvexHttpClient} from 'convex/browser';
import {makeFunctionReference} from 'convex/server';
import {parseRemotePublicFunctions} from './lib/convex-deployment-contract.mjs';
const name = 'utmost-fennec-280';
const url = 'https://utmost-fennec-280.convex.cloud';
const result = {revision:process.env.GITHUB_SHA, target:name, deployed:false, stage:'scope'};
try {
  const env = process.env;
  const key=env.DEV_KEY;
  if(env.GITHUB_REPOSITORY!=='PetFamily2/STAMPIX_APP' ||
     env.GITHUB_REF!=='refs/heads/integration/release-hardening-20261111' ||
     env.GITHUB_EVENT_NAME!=='push' || !/^[a-f0-9]{40}$/.test(result.revision))throw Error();
  result.stage='require_dev_key';
  if(!/^dev:utmost-fennec-280\|[^\s|]+$/.test(key??''))throw Error();
  const assertCurrent=async()=>{
    const headers={Authorization:'Bearer '+env.GH_TOKEN,Accept:'application/vnd.github+json',
      'User-Agent':'StampAix-DEV-sync','X-GitHub-Api-Version':'2022-11-28'};
    const reject=reason=>{result.prFailure=reason;throw Error();};
    if(!env.GH_TOKEN)reject('missing_token');
    const query=`query {
      repository(owner:"PetFamily2", name:"STAMPIX_APP") {
        pullRequest(number:26) {
          state headRefOid headRefName baseRefName headRepository { nameWithOwner }
        }
      }
    }`;
    for(const api of ['rest','graphql']){
      const rest=api==='rest';
      let response;
      try {
        response=await fetch('https://api.github.com/'+(rest?'repos/PetFamily2/STAMPIX_APP/pulls/26':'graphql'),{
          headers,redirect:'error',signal:AbortSignal.timeout(15000),
          ...(rest?{}:{method:'POST',body:JSON.stringify({query})})
        });
      } catch {
        if(rest){result.restFailure='transport';continue;}
        reject('graphql_transport');
      }
      if(rest && [500,502,503,504].includes(response.status)){
        result.restFailure=response.status;
        continue;
      }
      if(!response.ok)reject(api+'_'+response.status);
      const body=await response.json().catch(()=>reject(api+'_invalid_json'));
      if(!rest && body?.errors)reject('graphql_errors');
      const pr=rest?body:body?.data?.repository?.pullRequest;
      if(pr?.state!==(rest?'open':'OPEN'))reject('state');
      if((rest?pr.head?.sha:pr.headRefOid)!==result.revision)reject('revision');
      if((rest?pr.head?.repo?.full_name:pr.headRepository?.nameWithOwner)!==env.GITHUB_REPOSITORY)reject('repository');
      if('refs/heads/'+(rest?pr.head?.ref:pr.headRefName)!==env.GITHUB_REF)reject('branch');
      if((rest?pr.base?.ref:pr.baseRefName)!=='fix/dev-prod-parity-20261211')reject('base');
      result.prVerifiedBy=api;
      return;
    }
    reject('unavailable');
  };
  result.stage='current_head';
  await assertCurrent();
  const run=(args)=>{
    const r=spawnSync(process.execPath,['node_modules/convex/bin/main.js',...args,'--url',url,'--admin-key',key],{
      env:{HOME:env.HOME,PATH:env.PATH,CI:'true',NO_COLOR:'1',CONVEX_DEPLOY_KEY:key},
      encoding:'utf8',maxBuffer:128*1024*1024,timeout:420000});
    if(r.status!==0){
      result.cliFailure=args[0];
      result.permissionDenied=/unauthorized|forbidden|permission|401 |403 /i.test(r.stderr);
      result.outputLimit=r.error?.code==='ENOBUFS';
      throw Error();
    }
    return r;
  };
  const spec=()=>{
    let r;
    try {r=run(['function-spec'])} catch {return null}
    const v=JSON.parse(r.stdout);
    if(v.url!==url)throw Error();
    return parseRemotePublicFunctions(v);
  };
  const client=new ConvexHttpClient(url,{logger:false});
  const providers=()=>client.query(makeFunctionReference('webAuth:getProviderAvailability'),{});
  result.stage='providers';
  const before=await providers();
  result.stage='baseline_spec';
  const old=spec();
  result.specReadable=old!==null;
  const legacy=async()=>{
    const rows=await client.query(makeFunctionReference('customerCards:listBusinessCustomersBase'),{});
    if(!Array.isArray(rows)||rows.length)throw Error();
  };
  result.stage='baseline_public';
  if(!old) { await legacy(); delete result.cliFailure; }
  else
  if(!old.includes('customerCards:listBusinessCustomersBase')||!old.includes('webAuth:getProviderAvailability'))throw Error();
  result.stage='compatibility';
  const args=['deploy','--yes','--typecheck','disable','--codegen','disable'];
  const check=(post=false)=>{
    const r=run([...args,'--dry-run','--verbose']);
    const output=(r.stderr+'\n'+r.stdout).replace(/\x1b\[[0-9;]*m/g,'');
    result.diffEmitted=output.includes('"componentDiffs"');
    const diff=[...output.matchAll(/\{\r?\n  "(?:authDiff|componentDiffs|definitionDiffs)"[\s\S]*?\n\}/g)].flatMap(m=>{
      try{return [JSON.parse(m[0])]}catch{return []}
    }).find(t=>t.componentDiffs && t.authDiff);
    result.parsed=!!diff;
    if(!diff)throw Error();
    const start=output.match(/startPush: (\{\r?\n[\s\S]*?\n\})/);
    if(!start)throw Error();
    const sc=JSON.parse(start[1]).schemaChange;
    result.componentReports=Object.keys(diff.componentDiffs).length;
    result.indexReports=Object.keys(sc.indexDiffs??{}).length;
    const changed=d=>Object.values(d).some(a=>Array.isArray(a)&&a.length);
    result.authChanged=changed(diff.authDiff);
    const all=Object.values(diff.componentDiffs);
    if(post&&all.some(d=>d.moduleDiff.added.length||d.moduleDiff.removed.length))throw Error();
    result.schemaChanged=all.some(d=>d.schemaDiff!=null && d.schemaDiff.previous_schema!==d.schemaDiff.next_schema);
    result.indexChanged=Object.values(sc.indexDiffs??{}).some(changed)||all.some(d=>changed(d.indexDiff));
    result.cronChanged=all.some(d=>changed(d.cronDiff));
    result.moduleRemoved=all.some(d=>d.moduleDiff.removed.some(m=>!d.moduleDiff.added.includes(m)));
    if(result.authChanged||result.schemaChanged||result.indexChanged||result.cronChanged||result.moduleRemoved||all.some(d=>d.diffType.type!=='modify'))throw Error();
  };
  const dry=run([...args,'--dry-run']);
  if(/would (delete|remove|drop|add|enable)|Unmounted component|\[-\]|destructive|would disable/i.test(dry.stdout+' '+dry.stderr)){
    result.stage='destructive_change_refused';
    throw Error();
  }
  result.stage='diff';
  check();
  result.stage='recheck_head';
  await assertCurrent();
  if(env.APPLY_DEV==='true'){
    result.stage='sync_dev';
    run(args);
    result.deployed=true;
    result.stage='verify';
    check(true);
    await legacy();
    const live=spec();
    if(live){
    result.newFunction=live.includes('customerCards:listBusinessCustomerPage');
    result.oldFunction=live.includes('customerCards:listBusinessCustomersBase');
    }
    const after=await providers();
    result.providersUnchanged=['email','apple','google'].every(k=>before[k]===after[k]);
    if((live&&(!result.oldFunction||!result.newFunction))||!result.providersUnchanged)throw Error();
    result.stage=live?'verified':'verified_without_spec';
  } else {
    result.stage='dry_run_verified';
  }
} catch {
  process.exitCode=1;
}
console.info('DEV_RESULT '+JSON.stringify(result));

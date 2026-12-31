import {strict as assert} from 'node:assert';
import type {MapPatch} from '../apps/web/src/lib/shared-map';
import {publishEdits} from '../apps/web/src/lib/publish-edits';

const patch:MapPatch={
  upserts:[{
    type:'Feature',geometry:{type:'Point',coordinates:[5.6188,6.3982]},
    properties:{kind:'landmark',id:'gate',name:'Gate',info:'staff note',photos:['staff picture']},
  } as unknown as MapPatch['upserts'][number]],
  deletes:[],
};
let calls:{url:string;data:Record<string,unknown>}[]=[];
const send=async <T>(url:string,body?:unknown)=>{
  const data=JSON.parse(JSON.stringify(body));
  calls.push({url,data});
  return {ok:true as const,data:{stamp:'a'.repeat(64),published:!!data.publish,removing:0,left:0,boundary:false} as T};
};
async function check(){
  assert.match(await publishEdits('school',patch,send),/Published/);
  assert.equal(calls.length,2);
  assert.equal(calls[0].url,'map-editor/campuses/school/deploy');
  assert.equal(calls[0].data.mode,'changes');
  assert.equal(calls[0].data.publish,undefined);
  assert.deepEqual(calls[1].data.publish,{stamp:'a'.repeat(64)});
  assert.deepEqual(calls[1].data.dataset,calls[0].data.dataset);
  assert.doesNotMatch(JSON.stringify(calls),/staff/);
  calls=[];
  assert.match(await publishEdits('school',{...patch,deletes:['other']},send),/Review/);
  assert.equal(calls.length,0);
  const conflict=async<T>()=>({ok:true as const,data:{left:1,removing:0,boundary:false,stamp:'b'.repeat(64)} as T});
  assert.match(await publishEdits('school',patch,conflict),/Review/);
  const offline=async()=>({ok:false as const,status:503,error:'Offline'});
  assert.match(await publishEdits('school',patch,offline),/Saved for the team. Offline/);
  console.log('Mapkap Save checks passed');
}
await check();

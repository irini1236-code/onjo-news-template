import assert from 'node:assert/strict';import http from 'node:http';import {DatabaseSync} from 'node:sqlite';
import {initSchema,getAllSettings} from '../src/db.mjs';import {createArticle,patchArticle,getArticleApi,health} from '../src/routes/api.mjs';import {getArticle} from '../src/store.mjs';import {renderArticlePage} from '../src/views/pages.mjs';
const db=new DatabaseSync(':memory:');initSchema(db);const settings=getAllSettings(db);settings.api_key='fixture-patch-key';const tenant={slug:'fixture'};
const server=http.createServer((req,res)=>{const ctx={req,db,settings,tenant};if(req.url==='/api/health')return health(ctx,res);const id=Number(req.url.split('/').at(-1));if(req.method==='POST')return createArticle(ctx,res);if(req.method==='PATCH')return patchArticle(ctx,res,id);return getArticleApi(ctx,res,id);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port, headers={'content-type':'application/json','Authorization':'Bearer fixture-patch-key'};
const req=async(method,path,payload,h=headers)=>{const r=await fetch(base+path,{method,headers:h,...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:r.status,j:await r.json()};};
try{
 const healthCheck=await req('GET','/api/health');assert.equal(healthCheck.j.article_patch_revision,'text-v1');assert.ok(healthCheck.j.article_body_layouts.includes('greeting_box'));
 const source={title:'가상 원문 기사',subtitle:'부제',body:'가상 원문이다.',external_id:'onjo-fixture-protected',status:'draft',image_url:'https://news.example.kr/portrait.png'};
 const r=await req('POST','/api/onjo/articles',source);assert.equal(r.status,201,JSON.stringify(r));const path='/api/onjo/articles/'+r.j.id;
 const get=await req('GET',path,undefined,{'X-API-Key':'fixture-patch-key'});assert.equal(get.status,200);assert.equal(get.j.article.body,source.body);
 const corrected={expected_revision:get.j.article.revision,expected_external_id:source.external_id,title:'가상 정정 기사',subtitle:'수정 부제',body:'검증된 정정 문장이다.'};
 assert.equal((await req('PATCH',path,corrected,{'Content-Type':'application/json','X-Api-Key':'wrong'})).status,401);
 assert.equal((await req('PATCH',path,{...corrected,status:'published'})).status,400);
 assert.equal((await req('PATCH',path,{...corrected,expected_external_id:'onjo-wrong'})).status,409);
 const patched=await req('PATCH',path,corrected);assert.equal(patched.status,200,JSON.stringify(patched));assert.equal(patched.j.article.body,corrected.body);assert.equal(patched.j.article.status,'draft');assert.equal(patched.j.article.image,source.image_url);
 assert.equal((await req('PATCH',path,corrected)).status,409);const stored=getArticle(db,r.j.id);assert.equal(stored.body,corrected.body);assert.equal(stored.image,source.image_url);
 const greeting={...source,external_id:'onjo-greeting-box',title:'[신년사] 가상인 가상시장',body:'시민과 함께 여는 새해\n존경하는 시민 여러분, 감사합니다.\n2027년 1월 1일\n가상시장 가상인',body_layout:'greeting_box',image_layout:'left_200'};
 assert.equal((await req('POST','/api/onjo/articles',{...greeting,status:'published'})).status,400);
 const q=await req('POST','/api/onjo/articles',greeting);assert.equal(q.status,201,JSON.stringify(q));assert.equal(q.j.article.body_layout,'greeting_box');
 const item=getArticle(db,q.j.id);assert.equal(item.body,greeting.body);const html=renderArticlePage({settings,categories:[],article:item,related:[],rankingList:[],banners:[],tickerItems:[],lastEdited:''});assert.match(html,/class="art-body art-greeting"/);assert.match(html,/art-portrait/);assert.ok(html.includes('시민과 함께 여는 새해')&&html.includes('가상시장 가상인'));
 console.log('PASS Bearer/X-API-Key, GET exact text, guarded PATCH revision, stale/state/image protection, greeting gray box, draft-only and left portrait');
}finally{server.close();db.close();}
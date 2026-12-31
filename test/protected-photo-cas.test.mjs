import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'onjo-photo-cas-server-'));
process.env.DATA_DIR=tmp;process.env.TENANT='goodnews365';
Object.assign(process.env,{R2_ENDPOINT:'https://storage.example.invalid',R2_BUCKET:'fixture-bucket',R2_ACCESS_KEY_ID:'fixture-key',R2_SECRET_ACCESS_KEY:'fixture-secret',R2_PUBLIC_BASE_URL:'https://media.example.invalid/goodnews365',R2_KEY_PREFIX:'goodnews365'});
const {initSchema}=await import('../src/db.mjs');
// Simulate exact prior schema with pre-migration blank/photo rows. Adding the marker cannot certify them.
const migrationDb=new DatabaseSync(':memory:');initSchema(migrationDb);
migrationDb.exec('ALTER TABLE articles DROP COLUMN image_empty_confirmed');
migrationDb.prepare("INSERT INTO articles(title,body,image,image_sha256,image_input_sha256,source,external_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run('Old article','Original text','','','','onjo-api','onjo-'+'9'.repeat(64),'2026-12-01','2026-12-01');
const oldSchemaRow=migrationDb.prepare('SELECT * FROM articles').get();initSchema(migrationDb);
const newSchemaRow=migrationDb.prepare('SELECT * FROM articles').get();assert.equal(newSchemaRow.image_empty_confirmed,0);delete newSchemaRow.image_empty_confirmed;assert.deepEqual(newSchemaRow,oldSchemaRow);migrationDb.close();
const {createNewsServer}=await import('../server.mjs');
const {getTenant,closeAllTenants}=await import('../src/tenant.mjs');
const dir=path.join(tmp,'tenants','goodnews365');fs.mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(path.join(dir,'site.db'));initSchema(db);
db.prepare("INSERT INTO settings(key,value) VALUES ('api_key','fixture-photo-key') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();db.close();
fs.writeFileSync(path.join(tmp,'tenants.json'),JSON.stringify({default:'goodnews365',tenants:[{slug:'goodnews365',domain:'fixture.test'}]}));
const nativeFetch=globalThis.fetch;
const image=fs.readFileSync(new URL('fixture-photo-cas.b64',import.meta.url),'utf8').trim();
const inputDigest=crypto.createHash('sha256').update(Buffer.from(image,'base64')).digest('hex');
let uploadCalls=0;let racingId=0;let lastUpload;
globalThis.fetch=async(url,opts)=>{
 assert.match(String(url),/^https:\/\/storage\.example\.invalid\/fixture-bucket\/goodnews365\/tenants\/goodnews365\/uploads\//);
 assert.equal(opts.method,'PUT');uploadCalls++;lastUpload={url:String(url),headers:opts.headers,body:Buffer.from(opts.body)};
 if(racingId){getTenant('goodnews365').db.prepare("UPDATE articles SET body='기자 수동 수정 본문' WHERE id=?").run(racingId);racingId=0;}
 return new Response('',{status:200,headers:{etag:'fixture'}});
};
const srv=createNewsServer();await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+srv.address().port;
const req=async(method,url,json,key='fixture-photo-key')=>{
 const r=await nativeFetch(base+url,{method,headers:{'x-api-key':key,'content-type':'application/json'},...(json===undefined?{}:{body:JSON.stringify(json)})});return {status:r.status,j:await r.json()};
};
const source={external_id:'onjo-'+'a'.repeat(64),title:'원본 제목',subtitle:'부제',body:'원본 본문이다.\n\n둘째 문단이다.',reporter:'가상 기자',status:'published',body_align:'left',body_prefix:true,image_base64:image,image_caption:'기존 사진 설명',image_credit:'기관명',image_alt:'기존 대체문구'};
const protectedProjection=a=>Object.fromEntries(Object.keys(a).filter(k=>!['image','image_caption','image_credit','image_alt','image_sha256','image_input_sha256','image_empty_confirmed','updated_at'].includes(k)).map(k=>[k,a[k]]));
const proof=a=>({photo_only:true,expected_external_id:a.external_id,expected_photo_revision:a.photo_revision,expected_image_url:a.image,expected_image_sha256:a.image_sha256,image_base64:image,image_caption:'후착 실제 사진 설명',image_credit:'기관명',image_alt:'후착 사진 대체문구'});
const row=id=>getTenant('goodnews365').db.prepare('SELECT * FROM articles WHERE id=?').get(id);
try {
 const health=await req('GET','/api/health');assert.equal(health.j.article_photo_patch,'photo-v1');assert.equal(health.j.article_patch_revision,'text-v1');assert.equal(health.j.article_photo_empty,'empty-v1');
 const created=await req('POST','/api/onjo/articles',source);assert.equal(created.status,201,JSON.stringify(created.j));const id=created.j.id,route='/api/onjo/articles/'+id;
 const snapshot=created.j.article;assert.equal(snapshot.image_input_sha256,inputDigest);assert.match(snapshot.image_sha256,/^[a-f0-9]{64}$/);assert.equal(snapshot.image_alt,source.image_alt);assert.equal(snapshot.body,source.body);
 assert.equal((await req('GET',route)).j.article.photo_revision,snapshot.photo_revision);
 const before=row(id),request=proof(snapshot),calls=uploadCalls;
 assert.equal((await req('PATCH',route,request,'wrong')).status,401);
 for(const fields of [{title:'제목 변경'},{body:'본문 변경'},{subtitle:'부제 변경'},{body_align:'justify'},{status:'draft'},{category:'other'},{image_url:'https://evil.invalid'}])assert.equal((await req('PATCH',route,{...request,...fields})).status,400);
 assert.equal((await req('PATCH',route,{...request,expected_image_url:'https://evil.invalid'})).status,409);
 assert.equal((await req('PATCH',route,{...request,expected_photo_revision:'f'.repeat(64)})).status,409);
 assert.equal((await req('PATCH',route,{...request,image_base64:'eA=='})).status,400);
  const jpg=Buffer.from(image,'base64');
 const oversized=Buffer.from(jpg);let i=2;while(i<oversized.length-8){const m=oversized[i+1];if([192,193,194].includes(m)){oversized.writeUInt16BE(801,i+7);break;}i+=2+oversized.readUInt16BE(i+2);}
 for(const bad of [jpg.subarray(0,jpg.length-2),oversized,Buffer.from([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,217])])assert.equal((await req('PATCH',route,{...request,image_base64:bad.toString('base64')})).status,400);
 assert.equal(uploadCalls,calls);
 const ok=await req('PATCH',route,request);assert.equal(ok.status,200,JSON.stringify(ok.j));assert.deepEqual(ok.j.updated,['image','image_caption','image_credit','image_alt']);
 // v14.80: photo_only 교체 사진도 WebP(quality 85, 800×1000 이내)로 압축 저장 — 원본 JPEG 해시는 image_input_sha256 에 남는다.
 const updated=ok.j.article;assert.match(updated.image,/\.webp$/);assert.match(lastUpload.url,/\.webp$/);assert.equal(new Headers(lastUpload.headers).get('content-type'),'image/webp');assert.equal(lastUpload.body.subarray(0,4).toString('latin1'),'RIFF');assert.equal(lastUpload.body.subarray(8,12).toString('latin1'),'WEBP');assert.equal(updated.image_sha256,crypto.createHash('sha256').update(lastUpload.body).digest('hex'));assert.notEqual(updated.image_sha256,inputDigest);assert.ok(lastUpload.body.length<jpg.length);assert.equal(updated.image_input_sha256,inputDigest);assert.notEqual(updated.image,snapshot.image);assert.equal(updated.image_alt,request.image_alt);assert.deepEqual(protectedProjection(row(id)),protectedProjection(before));
 const actual=(await req('GET',route)).j.article;assert.equal(actual.photo_revision,updated.photo_revision);assert.equal(actual.image,updated.image);assert.equal(actual.image_credit,request.image_credit);
 assert.equal((await req('PATCH',route,request)).status,409);
 const html=await (await nativeFetch(base+'/article/'+id)).text();assert.ok(html.includes('alt="후착 사진 대체문구"'));assert.ok(html.includes('후착 실제 사진 설명'));
 // A manual edit of a field omitted from the old text-v1 revision also invalidates photo proof.
 getTenant('goodnews365').db.prepare("UPDATE articles SET body_align='justify' WHERE id=?").run(id);
 assert.equal((await req('PATCH',route,proof(actual))).status,409);
 const beforeRace=(await req('GET',route)).j.article;racingId=id;
 const race=await req('PATCH',route,proof(beforeRace));assert.equal(race.status,409);
 assert.equal(row(id).body,'기자 수동 수정 본문');assert.equal(row(id).image,beforeRace.image);assert.equal(row(id).title,source.title);assert.equal(row(id).status,'published');
 // Existing legacy/no confirmed photo digest must not be silently baselined.
 const legacy=await req('POST','/api/onjo/articles',{...source,external_id:'onjo-'+'b'.repeat(64),image_base64:'',image_url:'https://example.invalid/old.webp'});
 const old=legacy.j.article;assert.equal(old.image_sha256,'');assert.equal((await req('PATCH','/api/onjo/articles/'+legacy.j.id,{...proof(old),expected_image_sha256:'a'.repeat(64)})).status,409);
 // Only genuine new no-image POST may certify an empty baseline; all old/fallback/changed states fail closed.
 const noImageSource={...source,image_base64:'',image_caption:'',image_credit:'',image_alt:'',status:'draft'};
 const addEmpty=async(hex,extra={})=>req('POST','/api/onjo/articles',{...noImageSource,...extra,external_id:'onjo-'+hex.repeat(64)});
 const empty=await addEmpty('c');assert.equal(empty.status,201);const ea=empty.j.article, er='/api/onjo/articles/'+ea.id;
 assert.equal(ea.image_state,'empty-confirmed');assert.equal(ea.image,'');assert.equal(ea.representative_image,'');assert.equal(ea.image_sha256,'');assert.equal(ea.image_input_sha256,'');
 const eg=(await req('GET',er)).j.article;assert.equal(eg.image_state,'empty-confirmed');assert.equal(eg.photo_revision,ea.photo_revision);
 const replay=await addEmpty('c');assert.equal(replay.status,200);assert.equal(replay.j.duplicated,true);assert.equal(replay.j.article.image_state,undefined);
 const emptyProof=a=>({...proof(a),expected_image_state:'empty-confirmed'});
 const emptyBefore=row(ea.id),emptyCalls=uploadCalls;
 assert.equal((await req('PATCH',er,proof(eg))).status,400);
 assert.equal((await req('PATCH',er,{...emptyProof(eg),expected_photo_revision:'f'.repeat(64)})).status,409);
 assert.equal((await req('PATCH',er,{...emptyProof(eg),expected_image_url:'https://evil.invalid'})).status,400);
 assert.equal(uploadCalls,emptyCalls);
 const attached=await req('PATCH',er,emptyProof(eg));assert.equal(attached.status,200,JSON.stringify(attached.j));
 const aa=attached.j.article;assert.equal(aa.image_state,'present-confirmed');assert.equal(aa.image_input_sha256,inputDigest);assert.match(aa.image_sha256,/^[a-f0-9]{64}$/);assert.notEqual(aa.image_sha256,inputDigest);assert.match(aa.image,/\.webp$/);assert.deepEqual(protectedProjection(row(ea.id)),protectedProjection(emptyBefore));
 assert.equal(row(ea.id).image_empty_confirmed,0);assert.equal((await req('GET',er)).j.article.photo_revision,aa.photo_revision);
 assert.equal((await req('PATCH',er,emptyProof(eg))).status,409);
 // Pre-migration blank and manually altered article must not be baselined from GET.
 const oldBlank=await addEmpty('d');getTenant('goodnews365').db.prepare('UPDATE articles SET image_empty_confirmed=0 WHERE id=?').run(oldBlank.j.id);
 const oldBlankGet=(await req('GET','/api/onjo/articles/'+oldBlank.j.id)).j.article;assert.equal(oldBlankGet.image_state,'unknown');
 const pretendEmpty=a=>({...emptyProof(a),expected_image_url:'',expected_image_sha256:''});
 assert.equal((await req('PATCH','/api/onjo/articles/'+oldBlank.j.id,pretendEmpty(oldBlankGet))).status,409);
 const bodyPic=await addEmpty('e',{body:source.body+'\n<img src="https://example.invalid/body.jpg">'});assert.equal(bodyPic.status,201);assert.equal(bodyPic.j.article.image_state,'unknown');
 assert.equal((await req('PATCH','/api/onjo/articles/'+bodyPic.j.id,pretendEmpty(bodyPic.j.article))).status,409);
 const invalidIntent=await addEmpty('f',{image_url:'not-a-url'});assert.equal(invalidIntent.status,201);assert.equal(invalidIntent.j.article.image_state,'unknown');
 const m=await addEmpty('1');const mr='/api/onjo/articles/'+m.j.id;
 await req('PATCH',mr,{title:'Manual edit'});const mg=(await req('GET',mr)).j.article;assert.equal(mg.image_state,'unknown');assert.equal((await req('PATCH',mr,emptyProof(m.j.article))).status,409);assert.equal((await req('PATCH',mr,pretendEmpty(mg))).status,409);
 const raced=await addEmpty('2');const rr='/api/onjo/articles/'+raced.j.id;
 // v14.56: 등록대기 기사 사진은 비공개 보관(로컬 · R2 호출 없음)이므로, 업로드 중 경쟁 조건은 공개(published) 기사로 검증한다.
 getTenant('goodnews365').db.prepare("UPDATE articles SET status='published', published_at=? WHERE id=?").run(new Date().toISOString(),raced.j.id);racingId=raced.j.id;
 {const rg=(await req('GET',rr)).j.article;assert.equal((await req('PATCH',rr,emptyProof(rg))).status,409);}
 assert.equal(row(raced.j.id).image,'');
 const fallbackRace=await addEmpty('3');const fr='/api/onjo/articles/'+fallbackRace.j.id;getTenant('goodnews365').db.prepare('UPDATE articles SET body=? WHERE id=?').run('<img src="https://example.invalid/manual.jpg">',fallbackRace.j.id);
 const fg=(await req('GET',fr)).j.article;assert.equal(fg.image_state,'unknown');assert.equal((await req('PATCH',fr,pretendEmpty(fg))).status,409);
 console.log('PASS fresh empty POST/GET/CAS/GET, no duplicate, explicit blank proof, legacy blank, invalid media intent, body fallback, manual and race reject');
 console.log('PASS actual server photo-v1 capability + creation digest, photo-only allowlist, no editorial mutation, manual alignment, unknown legacy baseline, stale receipt, concurrent edit during upload, escaped rendered alt');
}finally{await new Promise(r=>srv.close(r));closeAllTenants();globalThis.fetch=nativeFetch;}

// v14.80: 후착 사진(photo_only) 교체도 WebP 자동 압축 통일 — 3곳 공통
//   ① photo_only 경로가 preserveJpeg 로 WebP 변환을 우회하지 않는다(모든 JPG·PNG·WebP 업로드 → WebP, GIF·MP4 예외)
//   ② photo_only PATCH 응답·R2 PUT 이 .webp / image/webp / RIFF-WEBP 이고 원본 JPEG 보다 작다
//   ③ 영수증: image_sha256=저장 WebP 해시 · image_input_sha256=업로드 JPEG 해시 · CAS(재전송 409) · 보호 필드 무변경
//   ④ 등록대기(비공개) 기사 사진도 private-media/ 에 .webp 로 저장
//   ⑤ 일반 PATCH 사진 교체도 .webp
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const read=(rel)=>fs.readFileSync(new URL('../'+rel,import.meta.url),'utf8');
const sha=(b)=>crypto.createHash('sha256').update(b).digest('hex');

/* ---------------------------------- 0) 소스 가드 ---------------------------------- */
const apiSrc=read('src/routes/api.mjs');
const uploadsSrc=read('src/uploads.mjs');
assert.ok(!apiSrc.includes('preserveJpeg:true')&&!apiSrc.includes('preserveJpeg: true'),'api.mjs must not pass preserveJpeg');
assert.ok(!uploadsSrc.includes('preserveJpeg = false')&&!uploadsSrc.includes('preserveJpeg && ext'),'uploads.mjs must not keep the preserveJpeg bypass');
assert.ok(uploadsSrc.includes('if (WEBP_EXTS.includes(ext)) {'),'JPG/PNG/WebP always compressed to WebP');
assert.ok(uploadsSrc.includes('compressToWebp(data, articlePhoto ? { maxWidth: 800, maxHeight: 1000, watermark: wmCfg } : { watermark: wmCfg })'),'article photo WebP bounds 800x1000');
const photoBlock=apiSrc.slice(apiSrc.indexOf('async function patchPhotoOnly'),apiSrc.indexOf('export async function patchArticle'));
assert.ok(/saveMedia\(ctx\.tenant,bytes,\{[^}]*articlePhoto:true[^}]*\}\)/.test(photoBlock),'photo_only uses shared articlePhoto saveMedia path');
assert.ok(photoBlock.includes("allowed:['jpg']"),'photo_only still accepts only validated JPEG input');

/* ---------------------------------- 1) HTTP + R2 목 하네스 ---------------------------------- */
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'onjo-v1480-webp-'));
process.env.DATA_DIR=tmp;process.env.TENANT='goodnews365';
Object.assign(process.env,{R2_ENDPOINT:'https://storage.example.invalid',R2_BUCKET:'fixture-bucket',R2_ACCESS_KEY_ID:'fixture-key',R2_SECRET_ACCESS_KEY:'fixture-secret',R2_PUBLIC_BASE_URL:'https://media.example.invalid/goodnews365',R2_KEY_PREFIX:'goodnews365'});
const {initSchema}=await import('../src/db.mjs');
const {createNewsServer}=await import('../server.mjs');
const {getTenant,closeAllTenants}=await import('../src/tenant.mjs');
const dir=path.join(tmp,'tenants','goodnews365');fs.mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(path.join(dir,'site.db'));initSchema(db);
db.prepare("INSERT INTO settings(key,value) VALUES ('api_key','fixture-photo-key') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();db.close();
fs.writeFileSync(path.join(tmp,'tenants.json'),JSON.stringify({default:'goodnews365',tenants:[{slug:'goodnews365',domain:'fixture.test'}]}));
const nativeFetch=globalThis.fetch;
const jpg=Buffer.from(fs.readFileSync(new URL('fixture-photo-cas.b64',import.meta.url),'utf8').trim(),'base64');
const image=jpg.toString('base64');const inputDigest=sha(jpg);
let uploads=[];
globalThis.fetch=async(url,opts)=>{
  assert.match(String(url),/^https:\/\/storage\.example\.invalid\/fixture-bucket\/goodnews365\/tenants\/goodnews365\/uploads\//);
  assert.equal(opts.method,'PUT');
  uploads.push({url:String(url),headers:new Headers(opts.headers),body:Buffer.from(opts.body)});
  return new Response('',{status:200,headers:{etag:'fixture'}});
};
const srv=createNewsServer();await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+srv.address().port;
const req=async(method,url,json,key='fixture-photo-key')=>{
  const r=await nativeFetch(base+url,{method,headers:{'x-api-key':key,'content-type':'application/json'},...(json===undefined?{}:{body:JSON.stringify(json)})});return {status:r.status,j:await r.json()};
};
const row=id=>getTenant('goodnews365').db.prepare('SELECT * FROM articles WHERE id=?').get(id);
const protectedProjection=a=>Object.fromEntries(Object.keys(a).filter(k=>!['image','image_caption','image_credit','image_alt','image_sha256','image_input_sha256','image_empty_confirmed','updated_at'].includes(k)).map(k=>[k,a[k]]));
try{
  const health=await req('GET','/api/health');assert.equal(health.j.article_photo_patch,'photo-v1');

  // (a) 일반 POST 업로드 — 기준선 WebP
  const source={external_id:'onjo-'+'a'.repeat(64),title:'원본 제목',subtitle:'부제',body:'원본 본문이다.\n\n둘째 문단이다.',reporter:'가상 기자',status:'published',body_align:'left',image_base64:image,image_caption:'기존 사진 설명',image_credit:'기관명',image_alt:'기존 대체문구'};
  const created=await req('POST','/api/onjo/articles',source);assert.equal(created.status,201,JSON.stringify(created.j));
  const snapshot=created.j.article,id=created.j.id,route='/api/onjo/articles/'+id;
  assert.match(snapshot.image,/\.webp$/,'POST photo stored as WebP');
  assert.match(snapshot.image_sha256,/^[a-f0-9]{64}$/);
  assert.equal(snapshot.image_input_sha256,inputDigest);
  assert.equal(uploads.length,1);assert.equal(uploads[0].headers.get('content-type'),'image/webp');assert.equal(snapshot.image_sha256,sha(uploads[0].body));

  // (b) photo_only 교체 — WebP 압축 저장
  const before=row(id);
  const request={photo_only:true,expected_external_id:snapshot.external_id,expected_photo_revision:snapshot.photo_revision,expected_image_url:snapshot.image,expected_image_sha256:snapshot.image_sha256,image_base64:image,image_caption:'후착 사진 설명',image_credit:'기관명',image_alt:'후착 사진 대체문구'};
  const ok=await req('PATCH',route,request);assert.equal(ok.status,200,JSON.stringify(ok.j));
  assert.deepEqual(ok.j.updated,['image','image_caption','image_credit','image_alt']);
  assert.equal(uploads.length,2);
  const up=uploads[1],updated=ok.j.article;
  assert.match(updated.image,/\.webp$/,'photo_only response URL is .webp');
  assert.match(up.url,/\.webp$/,'R2 object key is .webp');
  assert.equal(up.headers.get('content-type'),'image/webp');
  assert.equal(up.body.subarray(0,4).toString('latin1'),'RIFF');
  assert.equal(up.body.subarray(8,12).toString('latin1'),'WEBP');
  assert.ok(up.body.length<jpg.length,'WebP output smaller than source JPEG');
  assert.equal(updated.image_sha256,sha(up.body),'image_sha256 = stored WebP hash');
  assert.notEqual(updated.image_sha256,inputDigest);
  assert.equal(updated.image_input_sha256,inputDigest,'image_input_sha256 = uploaded JPEG hash');
  assert.notEqual(updated.image,snapshot.image);
  assert.notEqual(updated.photo_revision,snapshot.photo_revision);
  assert.equal(updated.image_alt,request.image_alt);
  assert.deepEqual(protectedProjection(row(id)),protectedProjection(before));
  const got=(await req('GET',route)).j.article;
  assert.equal(got.image,updated.image);assert.equal(got.image_sha256,updated.image_sha256);assert.equal(got.image_input_sha256,inputDigest);assert.equal(got.photo_revision,updated.photo_revision);
  assert.equal((await req('PATCH',route,request)).status,409,'stale receipt rejected');
  assert.equal(uploads.length,2,'rejected replay does not upload');

  // (c) 일반 PATCH 사진 교체도 WebP
  const patchGeneric=await req('PATCH',route,{image_base64:image});assert.equal(patchGeneric.status,200,JSON.stringify(patchGeneric.j));
  assert.equal(uploads.length,3);assert.equal(uploads[2].headers.get('content-type'),'image/webp');
  assert.match(patchGeneric.j.article.image,/\.webp$/,'generic PATCH photo is .webp');
  assert.equal((await req('GET',route)).j.article.image,patchGeneric.j.article.image);

  // (d) 등록대기 빈 기사에 photo_only 첫 사진 — 비공개 보관도 .webp
  const draftSrc={...source,external_id:'onjo-'+'c'.repeat(64),status:'draft',image_base64:'',image_caption:'',image_credit:'',image_alt:''};
  const d=await req('POST','/api/onjo/articles',draftSrc);assert.equal(d.status,201,JSON.stringify(d.j));
  const da=d.j.article,dr='/api/onjo/articles/'+da.id;
  assert.equal(da.image_state,'empty-confirmed');
  const dreq={photo_only:true,expected_external_id:da.external_id,expected_photo_revision:da.photo_revision,expected_image_state:'empty-confirmed',expected_image_url:'',expected_image_sha256:'',image_base64:image,image_caption:'비공개 사진',image_credit:'기관명',image_alt:'비공개 사진 대체문구'};
  const attached=await req('PATCH',dr,dreq);assert.equal(attached.status,200,JSON.stringify(attached.j));
  const aa=attached.j.article;
  assert.equal(aa.image_state,'present-confirmed');
  assert.match(aa.image,/\/api\/onjo\/private-media\/[a-z0-9-]+\.webp$/,'private photo stored as .webp');
  assert.equal(aa.image_input_sha256,inputDigest);
  assert.equal(uploads.length,3,'private photo does not use public R2');
  const privName=aa.image.split('/').pop();const privFile=path.join(dir,'private-media',privName);
  assert.ok(fs.existsSync(privFile),'private media file exists');
  const privBytes=fs.readFileSync(privFile);
  assert.equal(privBytes.subarray(0,4).toString('latin1'),'RIFF');
  assert.equal(privBytes.subarray(8,12).toString('latin1'),'WEBP');
  assert.equal(sha(privBytes),aa.image_sha256);

  console.log('PASS v1480-photo-webp: photo_only·일반 PATCH·POST·비공개 모두 WebP, 영수증 해시·CAS 유지');
}finally{await new Promise(r=>srv.close(r));closeAllTenants();globalThis.fetch=nativeFetch;}

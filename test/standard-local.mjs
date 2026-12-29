import assert from 'node:assert/strict';
import { createNewsServer } from '../server.mjs';
import { tenantDbPath, bootstrapHq } from '../src/tenant.mjs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db.mjs';
const legacy=new DatabaseSync(':memory:');initSchema(legacy);legacy.prepare("INSERT INTO articles(title,body,status,created_at,updated_at) VALUES(?,?,?,?,?)").run('old record','old body','draft','2020-01-01','2020-01-01');legacy.exec('DROP INDEX idx_articles_secondary_category; ALTER TABLE articles DROP COLUMN secondary_category_id');initSchema(legacy);assert.deepEqual({...legacy.prepare('SELECT title,body,secondary_category_id FROM articles').get()},{title:'old record',body:'old body',secondary_category_id:null});legacy.close();

const db=new DatabaseSync(tenantDbPath('standard-test'));
const key=db.prepare("SELECT value FROM settings WHERE key='api_key'").get().value;
const cat=db.prepare('SELECT id,slug,name FROM categories WHERE parent_id IS NULL LIMIT 1').get();
db.prepare('INSERT INTO categories(slug,name,parent_id,sort,created_at)VALUES(?,?,?,?,?)').run('region-test','검증지역',cat.id,999,new Date().toISOString());
const bootstrapEnv={ONJO_HQ_BOOTSTRAP_TENANT:'standard-test',ONJO_HQ_BOOTSTRAP_USERNAME:'hqtest',ONJO_HQ_BOOTSTRAP_PASSWORD:'HQonly1234567890'};
assert.equal(bootstrapHq(db,'other',bootstrapEnv),'not-configured');
assert.equal(bootstrapHq(db,'standard-test',{}),'not-configured');
assert.equal(bootstrapHq(db,'standard-test',{...bootstrapEnv,ONJO_HQ_BOOTSTRAP_USERNAME:'customer'}),'username-exists');
assert.equal(db.prepare("SELECT role FROM users WHERE username='customer'").get().role,'admin');
assert.equal(bootstrapHq(db,'standard-test',bootstrapEnv),'created');
assert.equal(bootstrapHq(db,'standard-test',{...bootstrapEnv,ONJO_HQ_BOOTSTRAP_USERNAME:'secondhq'}),'already-initialized');
assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE role='hq'").get().n,1);
const addCat=(slug,name,parent)=>{const existing=db.prepare('SELECT id FROM categories WHERE slug=?').get(slug);if(existing)return existing.id;return Number(db.prepare('INSERT INTO categories(slug,name,parent_id,sort,created_at)VALUES(?,?,?,?,?)').run(slug,name,parent,999,new Date().toISOString()).lastInsertRowid)};
const localId=addCat('local','지역 보도자료',null);addCat('sejong','세종',localId);addCat('education','교육',null);addCat('society','사회',null);addCat('politics','정치',null);addCat('chungnam','충남',localId);
let phantomId=addCat('phantom-edu','뉴스 > 교육',null);addCat('phantom-local','지역보도자료 > 세종시',null);
const srv=createNewsServer();await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
async function api(method,path,data){return fetch(base+path,{method,headers:{'x-api-key':key,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});}
try {
 let r=await api('POST','/api/onjo/articles',{title:'검증 원고',body:'본문입니다.',category:cat.name+' > 검증지역',is_top:true,status:'published',image_url:'https://example.invalid/photo.jpg',image_layout:'left_420'});
 assert.equal(r.status,201);let x=await r.json();assert.equal(x.article.category.slug,'region-test');assert.equal(x.article.is_top,false);assert.equal(x.article.image_layout,'left_420');
 db.prepare('UPDATE articles SET is_top=1 WHERE id=?').run(x.id);
 let patched=await api('PATCH','/api/onjo/articles/'+x.id,{is_top:false});
 assert.equal((await patched.json()).article.is_top,true);
 db.prepare('UPDATE articles SET is_top=0 WHERE id=?').run(x.id);
 let newsAlias=await api('POST','/api/onjo/articles',{title:'교육매핑',body:'본문',category:'뉴스 > 교육',status:'published'});assert.equal(newsAlias.status,201);assert.equal((await newsAlias.json()).article.category.slug,'education');
 let regionAlias=await api('POST','/api/onjo/articles',{title:'지역매핑',body:'본문',category:'지역보도자료 > 세종시',status:'published'});assert.equal(regionAlias.status,201);assert.equal((await regionAlias.json()).article.category.slug,'sejong');
 let oldCategory=await fetch(base+'/category/phantom-edu');assert.equal(oldCategory.status,200);assert(db.prepare('SELECT id FROM categories WHERE id=?').get(phantomId));let home=await(await fetch(base+'/')).text();assert(!home.includes('href="/category/phantom-edu"'));assert(!home.includes('href="/category/phantom-local"'));
 let dual=await api('POST','/api/onjo/articles',{title:'독립이중분류',body:'본문',category:'뉴스 > 교육',category_secondary:'지역보도자료 > 세종시',status:'published'});assert.equal(dual.status,201);let dx=await dual.json();assert.equal(dx.article.category.slug,'education');assert.equal(dx.article.secondary_category.slug,'sejong');
 for(const slug of ['education','sejong','local']){let rr=await fetch(base+'/category/'+slug);assert.equal(rr.status,200);assert((await rr.text()).includes('독립이중분류'));}
 let dp=await api('PATCH','/api/onjo/articles/'+dx.id,{category_secondary:'NONE'});assert.equal(dp.status,200);assert.equal((await dp.json()).article.secondary_category,null);
 let badSec=await api('POST','/api/onjo/articles',{title:'금지',body:'본문',category:'education',category_secondary:'미등록'});assert.equal(badSec.status,400);
for(const [category,expected] of [['news > 사회','society'],['뉴스 > 정치·행정','politics'],['지역보도자료 > 충남도','chungnam']]){let r=await api('POST','/api/onjo/articles',{title:'호환분류 '+expected,body:'본문',category,status:'published'});assert.equal(r.status,201,category);assert.equal((await r.json()).article.category.slug,expected);}
 db.prepare("UPDATE settings SET value='굿뉴스365' WHERE key='site_name'").run();
 db.prepare("INSERT INTO settings(key,value) VALUES('use_name_prefix','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
 let pref=await api('POST','/api/onjo/articles',{title:'말머리검증',body:'[기관] 첫 문장입니다.',subtitle:['첫 부제','둘째 부제'],body_prefix:true,external_id:'onjo-'+'f'.repeat(64),status:'published'});assert.equal(pref.status,201);let pfx=await pref.json();assert.equal(pfx.article.body_prefix,true);assert.equal(pfx.article.subtitle,'첫 부제\n둘째 부제');
 let rendered=await(await fetch(base+'/article/'+pfx.id)).text();assert(rendered.includes('[굿뉴스365]</strong> [기관]'));assert(rendered.includes('첫 부제<br>둘째 부제'));
 let rec=await(await api('GET','/api/onjo/articles/'+pfx.id)).json();assert.equal(rec.article.body_prefix,true);assert.equal(rec.article.subtitle,'첫 부제\n둘째 부제');
 let denied=await api('PATCH','/api/onjo/articles/'+pfx.id,{subtitle:'1\n2\n3'});assert.equal(denied.status,400);
 let bad=await api('POST','/api/onjo/articles',{title:'긴부제',body:'본문',subtitle:'가'.repeat(41),external_id:'onjo-'+'0'.repeat(64),status:'published'});assert.equal(bad.status,400);
 let legacy=await api('POST','/api/onjo/articles',{title:'기존형식',body:'본문',subtitle:'가'.repeat(41),status:'published'});assert.equal(legacy.status,201);
 let defaultOff=await api('POST','/api/onjo/articles',{title:'기본끄기',body:'본문',status:'published'});assert.equal((await defaultOff.json()).article.body_prefix,false);
 db.prepare("UPDATE settings SET value='1' WHERE key='use_name_prefix'").run();
 let defaultOn=await api('POST','/api/onjo/articles',{title:'기본켜기',body:'[굿뉴스365] 원문입니다.',status:'published'});let d=await defaultOn.json();assert.equal(d.article.body_prefix,true);let dhtml=await(await fetch(base+'/article/'+d.id)).text();assert(!dhtml.includes('[굿뉴스365]</strong> [굿뉴스365]'));
 let explicitOff=await api('POST','/api/onjo/articles',{title:'명시끄기',body:'본문',body_prefix:false,status:'published'});assert.equal((await explicitOff.json()).article.body_prefix,false);
 let greet=await api('POST','/api/onjo/articles',{title:'인사말',body:'인사드립니다.',body_prefix:true,body_layout:'greeting_box',status:'draft'});assert.equal((await greet.json()).article.body_prefix,false);
 let invalid=await api('POST','/api/onjo/articles',{title:'금지',body:'본문',category:'없는 > 추가',category_create:true});assert.equal(invalid.status,400);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM categories WHERE name LIKE '%>%'").get().n,2);
 let bodyPic=await api('POST','/api/onjo/articles',{title:'본문사진',body:'<img src="https://example.invalid/body.jpg" onerror="alert(1)">\n\n본문입니다.',category:cat.slug,status:'published'});
 assert.equal(bodyPic.status,201);let bp=await bodyPic.json();assert.equal(bp.article.image,'https://example.invalid/body.jpg');let h=await (await fetch(base+'/article/'+bp.id)).text();assert(!h.includes('onerror="alert(1)"'));assert(h.includes('body.jpg'));
 const login=async(username,password)=>{const r=await fetch(base+'/admin/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username,password}),redirect:'manual'});assert.equal(r.status,302);return r.headers.get('set-cookie').split(';')[0];};
 const customer=await login('customer','Customer1234');const hq=await login('hqtest','HQonly1234567890');
 for(const path of ['/admin/categories','/admin/type','/admin/api-key/regenerate'])assert.equal((await fetch(base+path,{headers:{cookie:customer}})).status,403);
 assert.equal((await fetch(base+'/admin/categories',{headers:{cookie:hq}})).status,200);
 const dash=await(await fetch(base+'/admin',{headers:{cookie:customer}})).text();assert(dash.includes('정확한 사용량 조회는 필요한 경우에만 실행합니다.'));
 const settingsHtml=await(await fetch(base+'/admin/settings',{headers:{cookie:customer}})).text();assert(!settingsHtml.includes('name="home_video_section"'));assert(!settingsHtml.includes('/admin/type'));
 const csrf=customer.split('=')[1];const old=db.prepare("SELECT value FROM settings WHERE key='home_video_section'").get()?.value;
 for(const path of ['/admin/type','/admin/plan','/admin/api-key/regenerate','/admin/categories/save'])assert.equal((await fetch(base+path,{method:'POST',headers:{cookie:customer,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_csrf:csrf,site_type:'feed'}),redirect:'manual'})).status,403);
 const save=await fetch(base+'/admin/settings',{method:'POST',headers:{cookie:customer,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_csrf:csrf,site_name:'온조테스트',home_video_section:'0',hero_right_category_slug:'fake'}),redirect:'manual'});assert.equal(save.status,302);assert.equal(db.prepare("SELECT value FROM settings WHERE key='home_video_section'").get()?.value,old);
 for(const type of ['classic','magazine','briefing','feed']){db.prepare("UPDATE settings SET value=? WHERE key='site_type'").run(type);const page=await fetch(base+'/');assert.equal(page.status,200);const html=await page.text();assert(html.includes('검증 원고')||html.includes('본문사진'));}
 const pol=await(await fetch(base+'/terms')).text();assert(!pol.includes('시행일:'));assert(pol.includes('온조테스트가 제공'));
 console.log('PASS: existing-only mapping, headline, body photo, role routes, forged settings, four home layouts, Korean policy');
}finally{srv.close();db.close();}

import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {initSchema,getAllSettings} from '../src/db.mjs';
import {createArticle,health} from '../src/routes/api.mjs';
import {getArticle} from '../src/store.mjs';
import {renderArticlePage} from '../src/views/pages.mjs';
const legacy=new DatabaseSync(':memory:');initSchema(legacy);
legacy.prepare("INSERT INTO articles (title,body,status,created_at,updated_at) VALUES (?,?,?,?,?)").run("existing article","existing body","draft",new Date().toISOString(),new Date().toISOString());
legacy.exec("ALTER TABLE articles DROP COLUMN image_layout");initSchema(legacy);
assert.deepEqual({...legacy.prepare("SELECT title,body,image_layout FROM articles").get()},{title:"existing article",body:"existing body",image_layout:""});
legacy.close();
const db=new DatabaseSync(':memory:');initSchema(db);const settings=getAllSettings(db);settings.api_key='fixture-test-key';
const tenant={slug:'fixture'};
const server=http.createServer((req,res)=>req.url==='/api/health'?health({tenant,settings},res):createArticle({req,db,settings,tenant},res));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const send=(p,key='fixture-test-key')=>fetch(base+'/api/onjo/articles',{method:'POST',headers:{'content-type':'application/json','X-API-Key':key},body:JSON.stringify(p)});
const source={title:'가상인 아산시장, 행사 참석',body:'가상인 아산시장은 오는 30일 행사에 참석한다.',image_url:'https://news.example.kr/logo.png',image_caption:'아산시 로고',image_credit:'아산시',status:'published',external_id:'fixture-left'};
try{
 let res=await fetch(base+'/api/health');assert.ok((await res.json()).article_image_layouts.includes('left_200'));
 assert.equal((await send({...source,image_layout:'left_200'},'wrong')).status,401);
 assert.equal((await send({...source,image_layout:'invalid'})).status,400);
 assert.equal((await send({...source,image_layout:'left_200',image_url:''})).status,400);
 res=await send({...source,image_layout:'left_200'});assert.equal(res.status,201);let a=await res.json();assert.equal(a.article.image_layout,'left_200');
 assert.equal(getArticle(db,a.id).image_layout,'left_200');
 let html=renderArticlePage({settings,categories:[],article:getArticle(db,a.id),related:[],rankingList:[],banners:[],tickerItems:[],lastEdited:''});
 assert.match(html,/class="art-body"[^>]*>\s*<figure class="art-figure art-portrait">/);assert.match(html,/width="200"/);assert.ok(html.includes(source.body));
 res=await send({...source,image_layout:'left_200'});assert.equal(res.status,200);assert.equal((await res.json()).id,a.id);
 res=await send({...source,external_id:'fixture-ordinary'});assert.equal(res.status,201);let ordinary=await res.json();assert.equal(ordinary.article.image_layout,'');
 html=renderArticlePage({settings,categories:[],article:getArticle(db,ordinary.id),related:[],rankingList:[],banners:[],tickerItems:[],lastEdited:''});
 assert.ok(!html.includes('art-portrait'));assert.match(html,/<figure class="art-figure">/);
  // v14.22: 칼럼·기자수첩·기고·동정·신년사·송년사 기사는 image_layout 없이도 대표 사진이 왼쪽 200px(art-portrait)로 통일된다
 res=await send({...source,title:'[동정] 가상인 아산시장',external_id:'fixture-column-200'});assert.equal(res.status,201);let colA=await res.json();
 html=renderArticlePage({settings,categories:[],article:getArticle(db,colA.id),related:[],rankingList:[],banners:[],tickerItems:[],lastEdited:''});
 assert.match(html,/class="art-body"[^>]*>\s*<figure class="art-figure art-portrait">/);assert.match(html,/width="200"/);
 console.log('PASS: rental left_200 capability, auth, validation, receipt, duplicate, article placement and normal article regression (v14.22 [동정]/[칼럼] auto 200px)');
}finally{server.close();db.close();}
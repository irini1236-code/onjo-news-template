
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {initSchema,getAllSettings} from '../src/db.mjs';
import {createArticle,patchArticle,health} from '../src/routes/api.mjs';
import {getArticle} from '../src/store.mjs';
import {renderArticlePage} from '../src/views/pages.mjs';
import {normalizeVideoInput,articleYoutubeId} from '../src/util.mjs';
const db=new DatabaseSync(':memory:');initSchema(db);
const settings=getAllSettings(db);settings.api_key='fixture-test-key';const tenant={slug:'fixture'};
const server=http.createServer((req,res)=>req.url==='/api/health'?health({tenant,settings},res):req.method==='PATCH'?patchArticle({req,db,settings,tenant},res,Number(req.url.split('/').pop())):createArticle({req,db,settings,tenant},res));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const send=(p,id=null,key='fixture-test-key')=>fetch(base+'/api/onjo/articles'+(id?'/'+id:''),{method:id?'PATCH':'POST',headers:{'content-type':'application/json','X-API-Key':key},body:JSON.stringify(p)});
const photo='https://news.example.kr/actual-photo.jpg',title='Fixture article',body='First article sentence.\n\nSecond article sentence.';
const orig={title,body,image_url:photo,image_caption:'Actual photo',image_credit:'Agency',status:'published'};
const yt='https://www.youtube.com/watch?v=Qqgp8ermPPQ',embed='https://www.youtube.com/embed/Qqgp8ermPPQ';
const render=id=>renderArticlePage({settings,categories:[],article:getArticle(db,id),related:[],rankingList:[],banners:[],tickerItems:[],lastEdited:''});
const position=(html,needle)=>{const n=html.indexOf(needle,html.indexOf('<article class="article article-main"'));assert.ok(n>=0,needle);return n;};
try{
 const caps=await(await fetch(base+'/api/health')).json();assert.equal(caps.article_video_photo_layout,'video-body-photo');
 const bad=['https://evil.example/youtube.com/watch?v=Qqgp8ermPPQ','https://www.youtube.com.evil.example/embed/Qqgp8ermPPQ','https://www.youtube.com@evil.example/watch?v=Qqgp8ermPPQ','http://www.youtube.com/watch?v=Qqgp8ermPPQ','https://evil.example/file.mp4','javascript:alert(1)','/uploads/../private.mp4','<iframe src="https://evil.example"></iframe>','https://www.youtube.com/watch?v=abc','<iframe src="https://www.youtube.com/embed/Qqgp8ermPPQ"></iframe><script>alert(1)</script>'];
 for(const input of bad){assert.equal(normalizeVideoInput(input),'');assert.equal((await send({...orig,video_url:input})).status,400);}
 assert.equal(articleYoutubeId({video_url:bad[0]}),'');
 assert.equal(articleYoutubeId({body:'Press '+bad[1]}),'');
 assert.equal((await send({...orig,video_url:yt},null,'wrong')).status,401);
 let r=await send({...orig,video_url:'<iframe width="640" height="360" src="'+embed+'" onload="alert(1)"></iframe>'});assert.equal(r.status,201);
 let d=await r.json();assert.equal(d.article.video_url,yt);assert.equal(d.article.video_orientation,'wide');assert.equal(d.article.representative_image,photo);assert.equal(d.article.image,photo);
 let html=render(d.id);assert.ok(position(html,'src="'+embed+'"')<position(html,'First article sentence.')&&position(html,'Second article sentence.')<position(html,'class="art-post-video-photo"'));assert.match(html,/class="art-post-video-photo">\s*<figure[^>]*>\s*<img src="https:\/\/news.example.kr\/actual-photo.jpg"/);assert.ok(!html.includes('onload="alert(1)"'));
 // Invalid patch cannot erase either field or mutate body.
 assert.equal((await send({video_url:bad[0],body:'changed'},d.id)).status,400);assert.equal(getArticle(db,d.id).body,body);assert.equal(getArticle(db,d.id).video_url,yt);
 const short='https://www.youtube.com/shorts/Qqgp8ermPPQ';r=await send({video_url:short},d.id);assert.equal(r.status,200);assert.equal((await r.json()).article.video_orientation,'shorts');assert.match(render(d.id),/video-embed is-shorts/);assert.equal(getArticle(db,d.id).image,photo);
 // Explicit video removal keeps photo and restores ordinary placement.
 r=await send({video_url:''},d.id);assert.equal(r.status,200);html=render(d.id);assert.ok(!html.includes('class="art-post-video-photo"'));assert.ok(position(html,'<figure class="art-figure">')<position(html,'First article sentence.'));
 // Inline first-body representative image is rendered once below the body; original remains intact.
 const inlineBody='<img src="'+photo+'">\n\n'+body;
 r=await send({title,body:inlineBody,video_url:yt,status:'draft',image_layout:'left_420'});assert.equal(r.status,201);d=await r.json();assert.equal(d.article.image,photo);html=render(d.id);assert.ok(position(html,'Second article sentence.')<position(html,'class="art-post-video-photo"'));assert.equal((html.match(/<img src="https:\/\/news.example.kr\/actual-photo.jpg"/g)||[]).length,1);assert.equal(getArticle(db,d.id).body,inlineBody);
 // Legacy iframe is rendered via safe canonical embed, never raw markup.
 r=await send({title,body:'<iframe src="'+embed+'"></iframe>\n\n'+body,image_url:photo,status:'published'});assert.equal(r.status,201);d=await r.json();html=render(d.id);assert.ok(position(html,'src="'+embed+'"')<position(html,'First article sentence.'));assert.ok(position(html,'Second article sentence.')<position(html,'class="art-post-video-photo"'));
 console.log('PASS video HTTPS validation, authorized POST/PATCH, separate image, shorts orientation, video/body/photo order, legacy embeds, unchanged text and ordinary layout');
}finally{server.close();db.close();}

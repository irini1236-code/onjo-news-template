import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initSchema,setSettings,getAllSettings} from '../src/db.mjs';
import {getArticleApi,deleteOnjoArticle} from '../src/routes/api.mjs';
import http from 'node:http';
const db=new DatabaseSync(':memory:');initSchema(db);const settings=getAllSettings(db);settings.api_key='test-key-not-production';
const col='external_id,title,subtitle,body,reporter,status,created_at,updated_at';
const now=new Date().toISOString(),external='onjo-'+'a'.repeat(64);
const id=Number(db.prepare('INSERT INTO articles ('+col+') VALUES (?,?,?,?,?,?,?,?)').run(external,'가상 기사','','기사 본문','시험 기자','draft',now,now).lastInsertRowid);
const other=Number(db.prepare('INSERT INTO articles ('+col+') VALUES (?,?,?,?,?,?,?,?)').run('manual-example','가상 기사','','기자 작성','시험 기자','draft',now,now).lastInsertRowid);
const server=http.createServer((req,res)=>{const ctx={req,db,settings};const id=Number(req.url.split('/').pop());return req.method==='DELETE'?deleteOnjoArticle(ctx,res,id):getArticleApi(ctx,res,id)});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const call=(id,method='GET',body,key='test-key-not-production')=>fetch(base+'/'+id,{method,headers:{'X-API-Key':key,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
try{
 let r=await call(id);assert.equal(r.status,200);let a=(await r.json()).article;const proof={external_id:external,title:a.title,reporter:a.reporter,withdrawal_token:a.withdrawal_token,confirm_withdrawal:true};
 assert.equal((await call(id,'DELETE',proof,'wrong')).status,401);
 assert.equal((await call(id,'DELETE', {...proof,external_id:'onjo-'+'b'.repeat(64)})).status,409);
 assert.equal((await call(id,'DELETE', {...proof,confirm_withdrawal:false})).status,400);
 db.prepare("UPDATE articles SET body='기자 수정' WHERE id=?").run(id);
 assert.equal((await call(id,'DELETE',proof)).status,409);assert.ok(db.prepare('SELECT id FROM articles WHERE id=?').get(id));
 db.prepare("UPDATE articles SET body='기사 본문',status='published' WHERE id=?").run(id);r=await call(id);a=(await r.json()).article;
 assert.equal((await call(id,'DELETE',{...proof,withdrawal_token:a.withdrawal_token})).status,409);
 db.prepare("UPDATE articles SET status='draft' WHERE id=?").run(id);r=await call(id);a=(await r.json()).article;
 r=await call(id,'DELETE',{...proof,withdrawal_token:a.withdrawal_token});assert.equal(r.status,200);assert.equal((await r.json()).deleted,true);
 assert.equal((await call(id)).status,404);assert.ok(db.prepare('SELECT id FROM articles WHERE id=?').get(other));
 console.log('PASS: rental exact withdrawal 8 checks; unrelated article preserved');
}finally{server.close();db.close();}
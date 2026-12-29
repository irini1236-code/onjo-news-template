// Run only on the private tenant server. Existing customer accounts cannot be converted by this command.
import { DatabaseSync } from 'node:sqlite';
import { tenantDbPath,isValidSlug } from './src/tenant.mjs';
import { hashPassword } from './src/auth.mjs';
import fs from 'node:fs';
const [tenant, username]=process.argv.slice(2);
const password=process.env.ONJO_HQ_ADMIN_PASSWORD||'';
if(!isValidSlug(tenant)||!/^[A-Za-z0-9_.-]{3,60}$/.test(username||'')||password.length<14)throw Error('Usage: privately set ONJO_HQ_ADMIN_PASSWORD (14+ chars), then node create-hq.mjs <tenant> <new username>');
const file=tenantDbPath(tenant);if(!fs.existsSync(file))throw Error('Tenant not found');
const db=new DatabaseSync(file);try{
 if(db.prepare('SELECT id FROM users WHERE username=?').get(username))throw Error('Username already exists: choose a separate HQ account');
 db.prepare('INSERT INTO users(username,password_hash,display_name,role,created_at)VALUES(?,?,?,?,?)').run(username,hashPassword(password),'온조 본사 관리자','hq',new Date().toISOString());
 console.log('HQ account created; no password printed');
}finally{db.close()}

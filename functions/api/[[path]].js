const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const cookie = (value, age) => `goji_session=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
async function digest(value) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))); }
const text = (s) => { if (typeof s !== 'string' || !s.trim() || s.trim().length > 100) throw Error('Texto inválido'); return s.trim().normalize('NFC'); };
const number = (s, min, max) => { const n = Number(s); if (!/^\d+$/.test(String(s ?? '')) || !Number.isSafeInteger(n) || n < min || n > max) throw Error('Número inválido'); return n; };
async function snapshot(db) {
 const [p,v,s] = await db.batch([db.prepare('SELECT id,name FROM products ORDER BY name,id'), db.prepare('SELECT v.id,v.product_id AS productId,p.name AS product,v.name,v.quantity,v.price FROM variants v JOIN products p ON p.id=v.product_id ORDER BY p.name,p.id,v.name,v.id'), db.prepare('SELECT id,product,variant,quantity,price,created_at AS createdAt FROM sales ORDER BY id DESC')]);
 return { products:p.results, variants:v.results, sales:s.results };
}
export async function onRequest({ request, env, params }) {
 const db=env.DB, path=Array.isArray(params.path)?params.path.join('/'):params.path;
 if (!db || !env.GOJINTORY_PASSWORD) return json({error:'El servidor aún no está configurado.'},503);
 if (request.method !== 'GET' && (request.headers.get('content-type') || '').split(';')[0] !== 'application/json') return json({error:'Solicitud inválida.'},415);
 if (request.method !== 'GET' && request.headers.get('origin') !== new URL(request.url).origin) return json({error:'Origen no permitido.'},403);
 const token=(request.headers.get('cookie')||'').split(/;\s*/).find(s=>s.startsWith('goji_session='))?.slice(13);
 try {
  if (path==='login' && request.method==='POST') {
   const now=Date.now(), ip=request.headers.get('CF-Connecting-IP') || 'unknown';
   const attempt=await db.prepare('SELECT attempts,until_ms FROM login_attempts WHERE ip=?').bind(ip).first();
   if (attempt && attempt.until_ms>now && attempt.attempts>=5) return json({error:'Demasiados intentos. Espera 15 minutos.'},429);
   const input=await request.json();
   const supplied=await digest(typeof input.password==='string' && input.password.length<=1024 ? input.password : '');
   const expected=await digest(env.GOJINTORY_PASSWORD);
   if (!crypto.subtle.timingSafeEqual(supplied,expected)) {
    await db.prepare('INSERT INTO login_attempts(ip,attempts,until_ms) VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN until_ms<=? THEN 1 ELSE attempts+1 END,until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END').bind(ip,now+900000,now,now).run();
    return json({error:'Contraseña incorrecta.'},401);
   }
   const session=hex(crypto.getRandomValues(new Uint8Array(32))), hashed=hex(await digest(session));
   await db.batch([db.prepare('DELETE FROM login_attempts WHERE ip=?').bind(ip),db.prepare('DELETE FROM sessions WHERE expires_at<?').bind(now),db.prepare('INSERT INTO sessions(token,expires_at) VALUES(?,?)').bind(hashed,now+28800000)]);
   return json({ok:true},200,{'Set-Cookie':cookie(session,28800)});
  }
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return json({error:'Inicia sesión.'},401);
  const hashed=hex(await digest(token));
  if (!(await db.prepare('SELECT token FROM sessions WHERE token=? AND expires_at>?').bind(hashed,Date.now()).first())) return json({error:'Inicia sesión.'},401);
  if (path==='logout' && request.method==='POST') { await db.prepare('DELETE FROM sessions WHERE token=?').bind(hashed).run(); return json({ok:true},200,{'Set-Cookie':cookie('',0)}); }
  if (path==='inventory' && request.method==='GET') return json(await snapshot(db));
  if (request.method!=='POST') return json({error:'No encontrado.'},404);
  if (Number(request.headers.get('content-length') || 0)>10000) return json({error:'Solicitud demasiado grande.'},413);
  const x=await request.json(), id=x.id===undefined?null:number(x.id,1,Number.MAX_SAFE_INTEGER); let result;
  if (path==='variant') {
   const name=text(x.name), q=number(x.quantity,0,999999), price=number(x.price,0,999999999);
   if (x.productId) result=await db.prepare('INSERT INTO variants(product_id,name,quantity,price) VALUES(?,?,?,?)').bind(number(x.productId,1,Number.MAX_SAFE_INTEGER),name,q,price).run();
   else { const product=text(x.product); await db.batch([db.prepare('INSERT INTO products(name) VALUES(?)').bind(product),db.prepare('INSERT INTO variants(product_id,name,quantity,price) SELECT id,?,?,? FROM products WHERE name=?').bind(name,q,price,product)]); }
  } else if (path==='sale') {
   const q=number(x.quantity,1,999999);
   result=await db.prepare('INSERT INTO sales(product,variant,quantity,price,created_at) SELECT p.name,v.name,?,v.price,? FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.quantity>=?').bind(q,Date.now(),id,q).run();
  } else if (path==='restock') { const q=number(x.quantity,1,999999); result=await db.prepare('UPDATE variants SET quantity=quantity+? WHERE id=? AND quantity<=?').bind(q,id,999999-q).run(); }
  else if (path==='edit') result=await db.prepare('UPDATE variants SET name=?,price=? WHERE id=?').bind(text(x.name),number(x.price,0,999999999),id).run();
  else if (path==='rename') result=await db.prepare('UPDATE products SET name=? WHERE id=?').bind(text(x.name),id).run();
  else return json({error:'No encontrado.'},404);
  if (result && !result.meta.changes) throw Error('No se pudo completar la operación');
  return json(await snapshot(db));
 } catch(e) { console.error('API error',e.message); return json({error:'No se pudo completar la operación. Revisa los datos e intenta de nuevo.'},400); }
}

const $ = selector => document.querySelector(selector);
let data, tab = 'available', action = '';
const money = n => '$ ' + Number(n).toLocaleString('es-CO');
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path, payload) {
  const response = await fetch('/api/' + path, payload === undefined ? {} : { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
  const result = await response.json(); if (!response.ok) { if (response.status === 401 && path !== 'login') showLogin(); throw Error(result.error); } return result;
}
function showLogin() { $('#login').classList.remove('hidden'); $('#dashboard').classList.add('hidden'); $('#logout').classList.add('hidden'); }
function showDashboard() { $('#login').classList.add('hidden'); $('#dashboard').classList.remove('hidden'); $('#logout').classList.remove('hidden'); render(); }
function render() {
  $('#value').textContent = money(data.variants.reduce((n,v) => n + v.price*v.quantity, 0)); $('#units').textContent = data.variants.reduce((n,v) => n+v.quantity,0).toLocaleString('es-CO'); $('#empty').textContent = data.variants.filter(v=>!v.quantity).length;
  document.querySelectorAll('.tab').forEach(b=>{ const active=b.dataset.tab===tab; b.classList.toggle('active',active); b.setAttribute('aria-pressed',String(active)); });
  const search = $('#search').value.trim().toLocaleLowerCase('es-CO');
  const match = (...s) => s.join(' ').toLocaleLowerCase('es-CO').includes(search);
  if(tab === 'sales') { const sales=data.sales.filter(s=>match(s.product,s.variant)); $('#list').innerHTML = sales.map(s=>`<article class="sale"><strong>${esc(s.product)} · ${esc(s.variant)}</strong><p>${s.quantity} × ${money(s.price)} · <b>${money(s.quantity*s.price)}</b></p><small class="muted">${esc(new Date(s.createdAt).toLocaleString('es-CO'))}</small></article>`).join('') || '<div class="empty-state">No hay ventas para mostrar.</div>'; return; }
  const variants = data.variants.filter(v => (tab === 'available' ? v.quantity > 0 : v.quantity === 0) && match(v.product,v.name));
  $('#list').innerHTML = data.products.filter(p=>variants.some(v=>v.productId===p.id)).map(p=>`<article class="product"><div class="product-head"><h3>${esc(p.name)}</h3><div class="actions"><button class="secondary" data-action="rename" data-id="${p.id}">Renombrar</button><button class="secondary" data-action="add" data-id="${p.id}">+ Versión</button></div></div>${variants.filter(v=>v.productId===p.id).map(v=>`<div class="variant"><div><strong>${esc(v.name)}</strong><p class="muted">${v.quantity} unidades · ${money(v.price)} por unidad</p></div><div class="actions">${v.quantity ? `<button data-action="sale" data-id="${v.id}">Vender</button>` : ''}<button class="secondary" data-action="restock" data-id="${v.id}">Reponer</button><button class="secondary" data-action="edit" data-id="${v.id}">Editar</button></div></div>`).join('')}</article>`).join('') || '<div class="empty-state">No hay productos en esta sección. Agrega un producto o revisa la búsqueda.</div>';
}
function field(name,label,type='text',value='',min='') { return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${min !== '' ? `min="${min}" step="1"` : 'maxlength="100"'} required></label>`; }
function openAction(kind,id) {
 action=kind; const p=data.products.find(p=>p.id===id), v=data.variants.find(v=>v.id===id); let html='';
 if(kind==='new') { $('#dialogTitle').textContent='Nuevo producto'; html=field('product','Producto')+field('name','Versión')+field('quantity','Cantidad inicial','number','0','0')+field('price','Precio por unidad (COP)','number','','0'); }
 if(kind==='add') { $('#dialogTitle').textContent='Agregar versión'; html=`<input type="hidden" name="productId" value="${id}">`+field('name','Versión')+field('quantity','Cantidad inicial','number','0','0')+field('price','Precio por unidad (COP)','number','','0'); }
 if(kind==='rename') { $('#dialogTitle').textContent='Renombrar producto'; html=`<input type="hidden" name="id" value="${id}">`+field('name','Nombre','text',p.name); }
 if(kind==='edit') { $('#dialogTitle').textContent='Editar versión'; html=`<input type="hidden" name="id" value="${id}">`+field('name','Versión','text',v.name)+field('price','Precio por unidad (COP)','number',v.price,'0'); }
 if(kind==='sale'||kind==='restock') { $('#dialogTitle').textContent=kind==='sale'?'Registrar venta':'Reponer existencias'; html=`<p>${esc(v.product)} · ${esc(v.name)} · ${v.quantity} unidades</p><input type="hidden" name="id" value="${id}">`+field('quantity','Cantidad','number','','1'); }
 $('#fields').innerHTML=html; $('#dialog').showModal();
}
$('#loginForm').addEventListener('submit',async e=>{e.preventDefault(); try{ await api('login',Object.fromEntries(new FormData(e.target))); e.target.reset(); data=await api('inventory'); $('#message').textContent=''; showDashboard(); }catch(err){$('#message').textContent=err.message;} });
$('#logout').addEventListener('click',async()=>{try{await api('logout',{});}finally{data=null;showLogin();}});
$('#new').addEventListener('click',()=>openAction('new'));
$('#new-mobile').addEventListener('click',()=>openAction('new'));
$('#close').addEventListener('click',()=>$('#dialog').close());
$('#search').addEventListener('input',render);
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>{tab=b.dataset.tab;$('#search').value='';render();}));
$('#list').addEventListener('click',e=>{const b=e.target.closest('[data-action]'); if(b)openAction(b.dataset.action,Number(b.dataset.id));});
$('#actionForm').addEventListener('submit',async e=>{e.preventDefault(); const payload=Object.fromEntries(new FormData(e.target)); try{data=await api(action==='new'||action==='add'?'variant':action,payload); $('#dialog').close(); $('#message').textContent=''; render();}catch(err){$('#message').textContent=err.message; $('#dialog').close();}});
api('inventory').then(snapshot=>{data=snapshot;showDashboard();}).catch(()=>showLogin());

import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto'
const E=process.env,U=E.DATABASE_URL,BUCKET='sites'
const H={'access-control-allow-origin':'*','access-control-allow-methods':'GET,HEAD,POST,PATCH,DELETE','access-control-allow-headers':'x-key,range,content-type','access-control-expose-headers':'content-length,content-range'}
const q=async(query,params=[])=>{const r=await fetch('https://'+new URL(U).hostname.replace(/^[^.]+/,'api')+'/sql',{method:'POST',headers:{'Neon-Connection-String':U},body:JSON.stringify({query,params})}),d=await r.json();if(!r.ok)throw Error(d.message);return d.rows}
const out=(d,status=200)=>Response.json(d,{status,headers:H})
const obj=v=>typeof v=='string'?JSON.parse(v):v||{}
// S3 presigned URL (SigV4)
const enc=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())
const hash=s=>createHash('sha256').update(s).digest('hex'),mac=(k,s)=>createHmac('sha256',k).update(s).digest()
function sign(method,key,sub){const u=new URL(E.AWS_ENDPOINT_URL_S3),path='/'+BUCKET+(key?'/'+key.split('/').map(enc).join('/'):'')
const at=new Date().toISOString().replace(/[-:]|\.\d+/g,''),day=at.slice(0,8),scope=`${day}/${E.AWS_REGION}/s3/aws4_request`
const qs=Object.entries({'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':E.AWS_ACCESS_KEY_ID+'/'+scope,'X-Amz-Date':at,'X-Amz-Expires':'21600','X-Amz-SignedHeaders':'host'}).map(([k,v])=>k+'='+enc(v)).join('&')+(sub?'&'+sub+'=':'')
const canon=[method,path,qs,'host:'+u.host+'\n','host','UNSIGNED-PAYLOAD'].join('\n')
let k='AWS4'+E.AWS_SECRET_ACCESS_KEY;for(const p of[day,E.AWS_REGION,'s3','aws4_request'])k=mac(k,p)
return u.origin+path+'?'+qs+'&X-Amz-Signature='+mac(k,['AWS4-HMAC-SHA256',at,scope,hash(canon)].join('\n')).toString('hex')}
// CORS for browser uploads: a bucket without a rule makes the PUT fail with "Failed to fetch"
let corsDone=false
async function setCors(){if(corsDone)return
const body='<CORSConfiguration><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>'
const r=await fetch(sign('PUT','','cors'),{method:'PUT',headers:{'content-md5':createHash('md5').update(body).digest('base64')},body})
if(r.ok)corsDone=true;else console.error('cors',r.status,await r.text())}
const TYPES={html:'text/html;charset=utf-8',htm:'text/html;charset=utf-8',css:'text/css;charset=utf-8',js:'text/javascript;charset=utf-8',mjs:'text/javascript;charset=utf-8',json:'application/json',txt:'text/plain;charset=utf-8',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',mp4:'video/mp4',webm:'video/webm',mp3:'audio/mpeg',wav:'audio/wav',wasm:'application/wasm',glb:'model/gltf-binary',gltf:'model/gltf+json',pdf:'application/pdf',woff:'font/woff',woff2:'font/woff2'}
const entry=f=>'index.html' in f?'index.html':Object.keys(f).find(n=>/\.html?$/i.test(n))
async function serve(r,id,name){const row=(await q('select files,html from live where id=$1',[id]))[0];if(!row)return out({},404)
const f=obj(row.files),v=f[name],head={...H,'content-type':TYPES[name.split('.').pop().toLowerCase()]||'application/octet-stream','cache-control':'no-cache'}
if(!v)return name=='index.html'&&row.html?new Response(row.html,{headers:head}):out({},404)
if(typeof v=='string')return new Response(Buffer.from(v.slice(v.indexOf(',')+1),'base64'),{headers:head})
const range=r.headers.get('range'),s=await fetch(sign('GET',v.k),{headers:range?{range}:{}})
if(!s.ok)return out({},s.status)
for(const h of['content-length','content-range','accept-ranges'])if(s.headers.has(h))head[h]=s.headers.get(h)
return new Response(s.body,{status:s.status,headers:head})}
const allowed=r=>!!E.KEY&&timingSafeEqual(Buffer.from(hash(r.headers.get('x-key')||'')),Buffer.from(hash(encodeURIComponent(E.KEY))))
export default async r=>{const m=r.method,url=new URL(r.url),p=url.searchParams,id=+p.get('id')||0
if(m=='OPTIONS')return new Response(null,{headers:H})
try{const s=url.pathname.match(/^\/s\/(\d+)\/(.*)$/)
if(s&&(m=='GET'||m=='HEAD'))return await serve(r,+s[1],decodeURIComponent(s[2])||'index.html')
if(p.has('ping')){console.log('ping ok',(await q('select id from live')).length);return out({})}
if(m=='GET'){if(p.has('history'))return out(await q('select id,at from versions where site=$1 order by id desc',[id]))
if(p.has('meta'))return out((await q('select '+(p.get('meta')=='files'?'files':'notes')+' j from live where id=$1',[id]))[0]||{})
if(!id)return out(await q("select id,name,updated_at,hits,(select coalesce(sum(case when jsonb_typeof(value)='object' then (value->>'s')::bigint else length(value#>>'{}')*3/4 end),0) from jsonb_each(files)) size,md5(notes::text) nv from live order by id"))
if(p.has('hit'))await q('update live set hits=hits+1 where id=$1',[id])
const row=(await q('select files,html is not null and html<>\'\' h from live where id=$1',[id]))[0]
return out({entry:row&&(entry(obj(row.files))||(row.h?'index.html':null))})}
if(!allowed(r))return out({},401)
const b=await r.text()
if(m=='POST'&&p.has('sign')){await setCors().catch(e=>console.error(String(e)));const k=`s/${id}/${randomUUID()}/${b}`;return out({k,url:sign('PUT',k)})}
if(m=='PATCH'){const j=JSON.parse(b),x=v=>v?JSON.stringify(v):null
for(const v of Object.values(j.files||{}))if(v&&!String(v.k).startsWith(`s/${id}/`))return out({},400)
const nf="jsonb_strip_nulls(files||coalesce($2::jsonb,'{}'))"
return out((await q(`update live set name=coalesce($1,name),files=${nf},html=case when $2::jsonb is null then html else (${nf})::text end,notes=jsonb_strip_nulls(notes||coalesce($3::jsonb,'{}')),updated_at=case when $2::jsonb is null then updated_at else now() end where id=$4 returning id`,[j.name||null,x(j.files),x(j.notes),id]))[0]||{})}
if(p.has('restore')){const old=(await q('select html from versions where id=$1 and site=$2',[+p.get('restore'),id]))[0]?.html;if(!old)return out({})
const files=old.startsWith('{')?old:JSON.stringify({'index.html':'data:text/html;base64,'+Buffer.from(old).toString('base64')})
return out((await q('update live set html=$1,files=$2::jsonb,updated_at=now() where id=$3 returning id',[files,files,id]))[0]||{})}
if(m=='POST')return out((await q('insert into live(name)values($1)returning id',[b]))[0])
if(m=='DELETE'){const rows=await q('select files::text t from live where id=$1 union all select html from versions where site=$1',[id])
const keys=new Set(rows.flatMap(x=>x.t?.startsWith('{')?Object.values(JSON.parse(x.t)).map(v=>v?.k).filter(Boolean):[]))
const d=(await q('delete from live where id=$1 returning id',[id]))[0]||{}
for(const k of keys)await fetch(sign('DELETE',k),{method:'DELETE'})
return out(d)}
return out({},404)}catch(e){console.error(String(e));return out({},500)}}

const U=process.env.DATABASE_URL,H={'access-control-allow-origin':'*','access-control-allow-headers':'x-key','access-control-allow-methods':'GET,POST,PATCH,DELETE'}
const q=async(query,params=[])=>{const r=await fetch('https://'+new URL(U).hostname.replace(/^[^.]+/,'api')+'/sql',{method:'POST',headers:{'Neon-Connection-String':U},body:JSON.stringify({query,params})}),d=await r.json();if(!r.ok)throw Error(d.message);return d.rows}
const out=(d,status=200)=>Response.json(d,{status,headers:H})
export default async r=>{const m=r.method,p=new URL(r.url).searchParams,id=+p.get('id')||0
if(m=='OPTIONS')return new Response(null,{headers:H})
try{if(p.has('ping')){console.log('ping ok',(await q('select id from live')).length);return out({})}
if(m=='GET'&&!p.has('history')&&!p.has('meta')){if(!id)return out(await q('select id,name,updated_at,hits,length(html) size,md5(notes::text) nv from live order by id'))
return out((await q(p.has('hit')?'update live set hits=hits+1 where id=$1 returning html':'select html from live where id=$1',[id]))[0]||{})}
if(!process.env.KEY||r.headers.get('x-key')!=process.env.KEY)return out({},401)
if(m=='GET'&&p.has('meta'))return out((await q('select '+(p.get('meta')=='files'?'files':'notes')+' j from live where id=$1',[id]))[0]||{})
if(m=='GET')return out(await q('select id,at,length(html) size from versions where site=$1 order by id desc',[id]))
const b=await r.text(),v=+p.get('restore')
if(m=='PATCH'){const j=JSON.parse(b),s=x=>x?JSON.stringify(x):null;return out((await q("update live set name=coalesce($1,name),html=coalesce($2,html),files=jsonb_strip_nulls(files||coalesce($3::jsonb,'{}')),notes=jsonb_strip_nulls(notes||coalesce($4::jsonb,'{}')),updated_at=case when $2::text is null then updated_at else now() end where id=$5 returning id",[j.name||null,j.html||null,s(j.files),s(j.notes),id]))[0]||{})}
const a=v?['update live set html=coalesce((select html from versions where id=$1 and site=$2),html),updated_at=now() where id=$2 returning id',[v,id]]:m=='POST'?['insert into live(name)values($1)returning id',[b]]:m=='DELETE'?['delete from live where id=$1 returning id',[id]]:0
return out(a&&(await q(...a))[0]||{})}catch(e){console.error(String(e));return out({},500)}}

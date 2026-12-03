import { PGlite } from '@electric-sql/pglite';
import { readFile,readdir } from 'node:fs/promises';
import { catalogSql } from '../scripts/seed.mjs';

export async function database(){
  const db=new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  const migrations=new URL('../supabase/migrations/',import.meta.url);
  for(const file of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(file,migrations),'utf8'));
  await db.exec(catalogSql());
  return {
    db,
    async api(uid:number,action:string,input:Record<string,unknown>={},owner=false){
      const res=await db.query<{value:any}>('select public.historia_api($1,$2,$3,$4) value',[uid,owner,action,input]);
      return res.rows[0].value;
    },
  };
}

export function fixture(paragraph='10-1-1',total=42) {
  return Array.from({length:total},(_,i)=>({
    id:paragraph+'-test-'+String(i+1).padStart(2,'0'),paragraph,status:'published',
    kind:'single',difficulty:'standard',prompt:'Вопрос '+(i+1),explanation:'Объяснение '+(i+1),
    options:['a','b','c','d'].map(x=>({id:x,label:'Вариант '+x.toUpperCase()})),correct:'a',pages:[18],
  }));
}

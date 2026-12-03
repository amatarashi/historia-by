import assert from 'node:assert/strict';
import { readFile,readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { writeSeed } from './seed.mjs';

const db=new PGlite(), migrations=new URL('../supabase/migrations/',import.meta.url);
try {
  const {generated,bank}=await writeSeed();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  for(const name of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(name,migrations),'utf8'));
  const sql=await readFile(generated,'utf8');
  await db.exec(sql);
  await db.exec(sql);
  const versions=await db.query('select count(*)::int count from historia.question_versions');
  assert.equal(versions.rows[0].count,bank.length,'Repeat import must not create new versions');
  const results=[];
  for(const [index,paragraph] of [...new Set(bank.map(q=>q.paragraph))].entries()) {
    const questions=bank.filter(q=>q.paragraph===paragraph);
    if(questions.length<20)continue;
    const byPrompt=new Map(questions.map(q=>[q.prompt,q]));
    const user=600+index,seen=new Set(),formats=new Set();
    async function rpc(action,input) {
      return (await db.query('select public.historia_api($1,false,$2,$3) data',[user,action,input])).rows[0].data;
    }
    for(const variant of [1,2]) {
      let state=await rpc('start',{mode:'test',size:10,paragraphs:[paragraph],variant});
      for(let position=1;position<=10;position++) {
        assert.equal(state.done,false);
        assert.equal(state.question.position,position);
        assert.equal(state.question.correct,undefined);
        const item=byPrompt.get(state.question.prompt);
        assert.ok(item&&!seen.has(item.id),'Wrong question or overlap between variants');
        seen.add(item.id);formats.add(item.kind);
        const clientId=id=>{
          const option=item.options.find(o=>o.id===id);
          const outward=state.question.options.find(o=>o.label===option.label&&o.side===option.side);
          assert.notEqual(outward.id,id,'Internal option IDs must stay on the server');
          return outward.id;
        };
        const correct=item.correct;
        const answer=typeof correct==='string'?clientId(correct):Array.isArray(correct)?correct.map(clientId):
          Object.fromEntries(Object.entries(correct).map(([key,value])=>[clientId(key),clientId(value)]));
        state=await rpc('confirm',{id:state.id,position,answer});
      }
      assert.equal(state.done,true);
      assert.equal(state.result.correct,10);
      assert.ok(state.result.review.every(q=>q.pages.length>0));
    }
    results.push({paragraph,distinctQuestions:seen.size,formats:[...formats].sort().join(', ')});
  }
  console.table(results);
} catch(error) {
  console.error(error.message);
  process.exitCode=1;
} finally {
  await db.close();
}

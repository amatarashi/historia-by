import { z } from 'npm:zod@4.4.3';
const status = z.enum(['draft','review','verified','published','archived']);
const slug = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,89}$/);
const title = z.string().trim().min(1).max(400);
const page = z.number().int().min(1).max(999);
const position = z.number().int().min(0).max(1000);
const identifier = { id: slug, title };
const published = z.boolean().optional();
const scale = z.array(z.number().int().min(0).max(100)).length(10)
  .refine((x) => x[0] === 0 && x.every((n,i) => i === 0 || n > x[i-1]));
const answer = z.union([slug,z.array(slug).max(20),z.record(slug,slug)]);
const attempt = { id: z.uuid() };
const base = { preview: z.boolean().optional(), rolePreview:z.enum(['teacher','student']).optional() };
const group={group:z.uuid()};
const note={...base,...group,note:z.uuid()};
const fraction=z.number().min(0).max(1);
const figures=z.array(z.object({
  x:fraction,y:fraction,w:fraction.positive(),h:fraction.positive(),at:fraction,
  side:z.enum(['left','right','center']),
}).refine(f=>f.x+f.w<=1.000001&&f.y+f.h<=1.000001)).max(16);
const transcript=z.string().max(30000);
const notePage={...note,page:z.uuid()};
const telegramId=z.string().regex(/^[1-9][0-9]{0,15}$/);
const offset=z.number().int().min(0).optional();

export const question = z.object({
  id: slug, paragraph: slug, status, kind: z.enum(['single','multiple','boolean','order','match']),
  difficulty: z.enum(['basic','standard','advanced']), prompt: title,
  explanation: z.string().trim().min(1).max(1600), correct: answer,
  options: z.array(z.object({ id: slug, label: title, side: z.enum(['left','right']).optional() })).min(2).max(20)
    .refine(o => new Set(o.map(x => x.id)).size === o.length && new Set(o.map(x => (x.side ?? '') + x.label.toLowerCase())).size === o.length),
  pages: z.array(page).min(1).max(12).refine(p => new Set(p).size === p.length),
}).refine(q => {
  if (q.kind !== 'match') return q.options.every(o => o.side === undefined);
  const left = q.options.filter(o => o.side === 'left').length;
  return left >= 2 && left * 2 === q.options.length && q.options.every(o => o.side !== undefined);
});

const schemas = {
  bootstrap: z.object(base), catalog: z.object(base), delete: z.object(base),
  attempt: z.object({ ...base,...attempt }),
  discard: z.object({ ...base,...attempt }),
  confirm: z.object({ ...base,...attempt,position: z.number().int().min(1).max(20), answer }),
  start: z.object({ ...base, mode: z.enum(['test','practice']), size: z.union([z.literal(10),z.literal(20)]),
    paragraphs: z.array(slug).max(100).optional(), book: slug.optional(), variant: z.number().int().min(1).max(6).optional() }),
  settings: z.object({ ...base, theme: z.enum(['auto','light','dark']).optional(), notices: z.boolean().optional() }),
  'admin.overview': z.object(base),
  'admin.people':z.object({...base,search:z.string().trim().max(120),offset}),
  'admin.teacher':z.object({...base,id:telegramId,enabled:z.boolean()}),
  'teacher.notes':z.object({...base,...group}),
  'student.notes':z.object({...base,...group}),
  'teacher.noteRead':z.object(note),
  'student.noteRead':z.object(note),
  'teacher.notePage':z.object(notePage),
  'student.notePage':z.object(notePage),
  'teacher.noteCreate':z.object({...base,...group,title:z.string().trim().min(1).max(100)}),
  'teacher.noteText':z.object({...notePage,text:transcript,manual:z.boolean().optional()}),
  'teacher.noteFigures':z.object({...notePage,figures}),
  'teacher.noteAdd':z.object({...notePage,figures:figures.optional(),text:transcript.optional(),image:z.string().max(360000).startsWith('/9j/').pipe(z.base64())}),
  'teacher.noteEdit':z.object({...notePage,move:z.number().int().min(-1).max(1)}),
  'teacher.notePublish':z.object({...note,published:z.boolean()}),
  'teacher.noteDelete':z.object(note),
  'teacher.groups':z.object(base),
  'teacher.create':z.object({...base,grade:z.union([z.literal(10),z.literal(11)])}),
  'teacher.roster':z.object({...base,...group}),
  'teacher.results':z.object({...base,...group,student:telegramId,offset}),
  'teacher.review':z.object({...base,...group,...attempt}),
  'teacher.remove':z.object({...base,...group,student:telegramId}),
  'teacher.rotate':z.object({...base,...group}),
  'student.invite':z.object({...base,invite:z.uuid()}),
  'student.join':z.object({...base,invite:z.uuid(),name:z.string().trim().min(1).max(100)}),
  'student.leave':z.object({...base,...group}),
  'admin.questions': z.object({ ...base,search: z.string().trim().max(120).optional(), paragraph: slug.optional(),
    status: status.optional(), offset: z.number().int().min(0).max(10000).optional() }),
  'admin.import': z.object({ ...base,questions: z.array(question).min(1).max(100)
    .refine(q => new Set(q.map(x => x.id)).size === q.length) }),
  'admin.status': z.object({ ...base,ids: z.array(slug).min(1).max(100), status }),
  'admin.content': z.discriminatedUnion('kind',[
    z.object({ ...base,kind:z.literal('textbook'), ...identifier, grade:z.union([z.literal(10),z.literal(11)]),
      part:z.union([z.literal(1),z.literal(2)]),year:z.number().int().min(1900).max(2100),subtitle:title,published }),
    z.object({ ...base,kind:z.literal('section'), ...identifier,textbook:slug,number:title,position }),
    z.object({ ...base,kind:z.literal('paragraph'), ...identifier,section:slug,number:title,position,first_page:page,last_page:page,
      summary:z.string().max(1200).optional(),published }).refine(p => p.last_page >= p.first_page),
  ]),
  'admin.settings': z.object({ ...base,maintenance: z.boolean().optional(), scale: scale.optional() }),
  'admin.announcement': z.object({ ...base,id:z.number().int().positive().optional(),
    message:z.string().trim().min(1).max(500).optional(),visible:z.boolean().optional() })
    .refine(x => Boolean(x.id || x.message)),
};

export function parseAction(name: string, input: unknown) {
  if (!Object.hasOwn(schemas,name)) return null;
  return schemas[name as keyof typeof schemas].safeParse(input);
}

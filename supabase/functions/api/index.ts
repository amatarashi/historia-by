import { telegramProfile } from '../_shared/telegram.ts';
import { parseAction } from '../_shared/schema.ts';

const env = (key: string) => Deno.env.get(key) ?? '';
const backend = env('SUPABASE_URL');
const key = env('SUPABASE_SERVICE_ROLE_KEY');
const app = env('WEB_APP_URL');
const developerId = env('OWNER_TELEGRAM_ID');
const origins = new Set([app ? new URL(app).origin : '',env('DEV_ORIGIN')].filter(Boolean));
const statusCodes: Record<string,number> = { forbidden:403, not_found:404, maintenance:503, rate_limited:429,
  insufficient:409, already_confirmed:409, out_of_order:409, invalid_answer:400, invalid:400 };

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? '';
  const headers = new Headers({'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',
    'X-Content-Type-Options':'nosniff'});
  const send = (payload: unknown, status = 200) => Response.json(payload,{status,headers});
  if (origin && !origins.has(origin)) return send({error:'forbidden'},403);
  if (origin) headers.set('Access-Control-Allow-Origin',origin);
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers','Content-Type, X-Telegram-Init-Data');
    headers.set('Access-Control-Max-Age','600');
    return new Response(null,{status:204,headers});
  }
  if (request.method !== 'POST') return send({error:'method'},405);
  const user = await telegramProfile(request.headers.get('x-telegram-init-data') ?? '',env('TELEGRAM_BOT_TOKEN'));
  if (!user) return send({error:'telegram_auth'},401);
  let name: string | undefined;
  try {
    const reader = request.body?.getReader();
    if (!reader) return send({error:'invalid'},400);
    const decoder = new TextDecoder();
    let raw = '', length = 0;
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length>384_000) {
        await reader.cancel();
        return send({error:'body_size'},413);
      }
      raw += decoder.decode(value,{stream:true});
    }
    let body;
    try { body = JSON.parse(raw+decoder.decode()); }
    catch { return send({error:'invalid'},400); }
    if (!body || typeof body.action !== 'string') return send({error:'invalid'},400);
    name = body.action;
    const parsed = parseAction(body.action,body.input ?? {});
    if (!parsed?.success) return send({error:'invalid',issues:parsed?.error.issues.map(x=>x.path.join('.'))},400);
    const usesClassInvite=body.action==='bootstrap'||body.action==='student.invite'||body.action==='student.join'||
      body.action==='student.notes'||body.action==='student.notePage'||body.action==='student.noteRead';
    const result = await fetch(backend+'/rest/v1/rpc/historia_api',{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({uid:user.id,owner_access:String(user.id)===developerId,action:body.action,
        input:{...parsed.data,...(usesClassInvite?{_developerId:developerId}:{}),
          ...(body.action==='bootstrap'?{_telegramProfile:user}:{})}}),
    });
    if (!result.ok) {
      const failure = await result.json().catch(() => ({}));
      console.error(JSON.stringify({action:name,code:failure.code ?? result.status}));
      const known = typeof failure.code === 'string' && /^(22|23)|^P0002$/.test(failure.code);
      return send({error:known?'invalid':'server'},known?400:502);
    }
    const value = await result.json();
    return send(value,value?.error ? statusCodes[value.error] ?? 500 : 200);
  } catch {
    console.error(JSON.stringify({action:name ?? 'unknown',code:'unhandled'}));
    return send({error:'server'},502);
  }
});

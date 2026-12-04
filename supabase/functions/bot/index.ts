import { sameText } from '../_shared/telegram.ts';
const env = (name: string) => Deno.env.get(name) ?? '';
const paths: Record<string,string> = {start:'/',app:'/',profile:'/profile',stats:'/progress',help:'/',about:'/'};
const texts: Record<string,string> = {
  start:'Добро пожаловать в Historia BY! Выберите учебник, пройдите тест и откройте разбор ответов.',
  app:'Откройте Historia BY, чтобы продолжить.', profile:'Ваши настройки доступны в профиле Historia BY.',
  stats:'Личные результаты и достижения доступны в приложении.',
  help:'Выберите учебник, затем параграф. Подтверждённый ответ сохраняется автоматически. Разбор доступен после завершения теста.',
  about:'Historia BY — бесплатные тесты по истории Беларуси и всемирной истории для 10–11 классов.',
};
Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null,{status:405});
  const secret = env('TELEGRAM_WEBHOOK_SECRET');
  if (!secret || !sameText(request.headers.get('x-telegram-bot-api-secret-token') ?? '',secret)) {
    return new Response(null,{status:403});
  }
  const payload = await request.json().catch(() => null);
  const msg = payload?.message;
  if (msg?.chat?.type !== 'private' || !Number.isSafeInteger(msg.chat.id) || typeof msg.text !== 'string') {
    return new Response(null,{status:200});
  }
  const command = /^\/([a-z]+)(?:@\w+)?(?:\s|$)/.exec(msg.text)?.[1];
  if (!command || !Object.hasOwn(paths,command)) return new Response(null,{status:200});
  const token = env('TELEGRAM_BOT_TOKEN');
  let url: URL;
  try {
    url = new URL(env('WEB_APP_URL'));
  } catch {
    console.error('Bot Web App URL is unavailable');
    return new Response(null,{status:503});
  }
  if (!token || url.protocol !== 'https:') return new Response(null,{status:503});
  url.hash = paths[command];
  const result = await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{
    signal:AbortSignal.timeout(8_000),
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({chat_id:msg.chat.id,text:texts[command],
      reply_markup:{inline_keyboard:[[{text:'Открыть Historia BY', web_app:{url:url.href}}]]}}),
  }).catch(() => null);
  const body = await result?.json().catch(() => null);
  if (result?.ok && body?.ok === true) return new Response(null,{status:200});
  const description = typeof body?.description === 'string' ? body.description : '';
  if ((result?.status === 403 || result?.status === 400) &&
      /bot was blocked by the user|user is deactivated|chat not found/i.test(description)) {
    return new Response(null,{status:200});
  }
  console.error(JSON.stringify({operation:'sendMessage',status:result?.status ?? 'network'}));
  return new Response(null,{status:502});
});

import { sameText } from '../_shared/telegram.ts';
const env = (name: string) => Deno.env.get(name) ?? '';
const paths: Record<string,string> = {start:'/',app:'/',profile:'/profile',stats:'/progress',help:'/',about:'/'};
const texts: Record<string,string> = {
  start:'Добро пожаловать в historia. Выбирай учебник, проверяй знания и отслеживай прогресс.',
  app:'Готовы продолжить? Откройте historia.', profile:'Ваши настройки в профиле historia.',
  stats:'Личные результаты и достижения доступны в приложении.',
  help:'Выберите учебник, затем параграф. Подтверждённый ответ сохраняется автоматически. Разбор доступен после завершения теста.',
  about:'historia. — бесплатные тесты по истории Беларуси и всемирной истории для 10–11 классов. История ближе, чем кажется.',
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
  const url = new URL(env('WEB_APP_URL'));
  url.hash = paths[command];
  const result = await fetch('https://api.telegram.org/bot'+env('TELEGRAM_BOT_TOKEN')+'/sendMessage',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({chat_id:msg.chat.id,text:texts[command],
      reply_markup:{inline_keyboard:[[{text:'Открыть historia.', web_app:{url:url.href}}]]}}),
  }).catch(() => null);
  if (!result?.ok) console.error(JSON.stringify({operation:'sendMessage',status:result?.status ?? 'network'}));
  return new Response(null,{status:result?.ok ? 200 : 502});
});

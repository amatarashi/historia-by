import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let handle: (request: Request) => Promise<Response>;
const send = vi.fn();
const config: Record<string,string> = {
  TELEGRAM_WEBHOOK_SECRET:'test-secret',
  TELEGRAM_BOT_TOKEN:'test-token',
  WEB_APP_URL:'https://historia.test/',
};

function command(text: string, type = 'private', secret = 'test-secret') {
  return handle(new Request('https://historia.test/bot',{
    method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},
    body:JSON.stringify({message:{chat:{id:123,type},text}}),
  }));
}

describe('Telegram bot webhook',()=>{
  beforeAll(async()=>{
    vi.stubGlobal('Deno',{env:{get:(name: string)=>config[name]},serve:(listener: typeof handle)=>{handle=listener;}});
    vi.stubGlobal('fetch',send);
    await import('../supabase/functions/bot/index.ts');
  });
  afterAll(()=>vi.unstubAllGlobals());
  beforeEach(()=>send.mockReset());

  it('only responds to authenticated private commands',async()=>{
    expect((await command('/start','private','invalid')).status).toBe(403);
    expect((await command('/start','group')).status).toBe(200);
    expect((await command('/unknown')).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([['start','/'],['app','/'],['profile','/profile'],['stats','/progress'],['help','/'],['about','/']])(
    'opens the correct Mini App screen for /%s',async(name,route)=>{
      send.mockResolvedValue(Response.json({ok:true}));
      expect((await command('/'+name+'@HistoriaBYBot')).status).toBe(200);
      expect(send).toHaveBeenCalledTimes(1);
      const body=JSON.parse(send.mock.calls[0][1].body);
      expect(body.reply_markup.inline_keyboard).toEqual([[{
        text:'Открыть Historia BY', web_app:{url:'https://historia.test/#'+route},
      }]]);
      expect(body.text).not.toMatch(/github\.com|github\.io/i);
    },
  );

  it('requests a retry for transient delivery failures',async()=>{
    send.mockRejectedValueOnce(new Error('offline'));
    expect((await command('/start')).status).toBe(502);
    send.mockResolvedValueOnce(Response.json({ok:false,description:'Too Many Requests'},{status:429}));
    expect((await command('/start')).status).toBe(502);
  });

  it('acknowledges chats where delivery is permanently unavailable',async()=>{
    send.mockResolvedValueOnce(Response.json({ok:false,description:'Forbidden: bot was blocked by the user'},{status:403}));
    expect((await command('/start')).status).toBe(200);
  });
});

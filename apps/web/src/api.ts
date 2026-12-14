import catalog from '../../../packages/shared/catalog.json';
import coverage from '../../../packages/shared/coverage.json';
const starterTopics:Record<string,{count:number;summary:string}>=coverage;

export type Theme = 'auto'|'light'|'dark';
export type Settings = {theme:Theme;notices:boolean};
export type Option = {id:string;label:string;side?:'left'|'right'};
export type Answer = string|string[]|Record<string,string>;
export type Question = {position:number;prompt:string;kind:'single'|'multiple'|'boolean'|'order'|'match';options:Option[]};
export type Review = Question & {answer:Answer;correct:Answer;accurate:boolean;explanation:string;paragraph:string;book:string;pages:number[]};
export type Result = {correct:number;total:number;grade:number;seconds:number;percent:number;previous:number|null;review:Review[]};
export type Attempt = {id:string;title:string;size:number;mode:'test'|'practice'} &
  ({done:false;question:Question}|{done:true;result:Result});
export type Paragraph = {id:string;number:string;title:string;first_page:number;last_page:number;count:number;summary:string;published:boolean};
export type Section = {id:string;number:string;title:string;paragraphs:Paragraph[]};
export type Book = {id:string;grade:number;part:number;title:string;subtitle:string;year:number;sections:Section[];published:boolean};
export type History = {id:string;title:string;finished_at:string;targets:string[];percent:number;correct:number;total:number};
export type Progress = {tests:number;answers:number;accuracy:number|null;streak:number;mistakes:number;history:History[];
  topics:{id:string;title:string;textbook:string;attempts:number;best:number;average:number}[];
  achievements:{id:string;title:string;description:string;earned:boolean}[]};
export type Role = 'OWNER'|'TEACHER'|'STUDENT';
export const roleLabel:Record<Role,string>={OWNER:'Разработчик',TEACHER:'Учитель',STUDENT:'Ученик'};
export type RolePreview = 'teacher'|'student'|null;
export type StudentGroup = {id:string;grade:10|11;name:string};
export type Session = {role:Role;developer?:boolean;telegramId?:string;groups?:StudentGroup[];settings:Settings;progress:Progress;active:string|null;canDiscard?:boolean;
  maintenance:boolean;notifications:{id:number;message:string}[];announcements:{id:number;message:string}[]};

type TelegramWebApp = {
  initData:string; colorScheme:'light'|'dark'; ready():void; expand():void; openTelegramLink(url:string):void;
  openLink?(url:string):void;
  isFullscreen?:boolean; requestFullscreen?():void; exitFullscreen?():void;
  isVersionAtLeast?(version:string):boolean;
  enableClosingConfirmation?():void; disableClosingConfirmation?():void;
  close?():void;
  BackButton:{show():void;hide():void;onClick(f:()=>void):void;offClick(f:()=>void):void};
  HapticFeedback?:{impactOccurred(style:'light'):void};
  onEvent(event:string,listener:()=>void):void;offEvent(event:string,listener:()=>void):void;
};
declare global { interface Window { Telegram?:{WebApp:TelegramWebApp} } }
export const telegram = () => window.Telegram?.WebApp;
function apiEndpoint(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    // The catalog can still be opened without a configured API.
  }
}
const configured = apiEndpoint(import.meta.env.VITE_API_URL);
export const apiAvailable = configured !== undefined;
export const launchData = () => telegram()?.initData ?? '';
let rolePreview:RolePreview = null;
export function setRolePreview(value:RolePreview) { rolePreview=value; }
const messages: Record<string,string> = {
  telegram_auth:'Сессия истекла. Закройте приложение и откройте его снова через Telegram.',
  forbidden:'У вас нет доступа к этому разделу.', not_found:'Запись не найдена.',
  maintenance:'Ведутся технические работы. Зайдите позже.', rate_limited:'Слишком много запросов. Подождите минуту.',
  insufficient:'Для этого варианта пока не хватает вопросов.', already_confirmed:'Этот ответ уже сохранён.',
  out_of_order:'Попытка изменилась. Откройте текущий вопрос снова.', invalid_answer:'Проверьте выбранные варианты ответа.',
  invalid:'Проверьте поля и формат данных.', server:'Сервер временно недоступен. Попробуйте ещё раз.',
  note_limit:'Лимит группы — 100 конспектов и 400 страниц, в одном конспекте до 120 страниц.',
  body_size:'Файл слишком большой. Разделите импорт на несколько частей.',
  network:'Не удалось получить подтверждение от сервера. Проверьте соединение и повторите.',
};

export class ApiError extends Error {
  constructor(public code:string, public issues?:string[]) {
    super([messages[code] ?? messages.server, issues?.filter(Boolean).join(', ')].filter(Boolean).join(' '));
  }
}

export async function call<T>(action:string,input:Record<string,unknown>={},signal?:AbortSignal):Promise<T> {
  const credentials = launchData();
  if (!configured || !credentials) throw new ApiError('telegram_auth');
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort',cancel,{once:true});
  const timeout = window.setTimeout(() => controller.abort(),18_000);
  try {
    const response=await fetch(configured,{
      method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json','X-Telegram-Init-Data':credentials},
      body:JSON.stringify({action,input:{...input,preview:rolePreview==='student',rolePreview:rolePreview??undefined}}),
    });
    const value:unknown = await response.json().catch(error => {
      if (controller.signal.aborted) throw error;
      return null;
    });
    if (!value || typeof value !== 'object') throw new ApiError('server');
    const payload = value as {error?: unknown;issues?: unknown};
    if (!response.ok || typeof payload.error === 'string') {
      const issues = Array.isArray(payload.issues) ? payload.issues.filter((issue): issue is string => typeof issue === 'string') : undefined;
      throw new ApiError(typeof payload.error === 'string' ? payload.error : 'server',issues);
    }
    return value as T;
  } catch (e) {
    if (signal?.aborted || e instanceof ApiError) throw e;
    throw new ApiError('network');
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort',cancel);
  }
}

export const publicCatalog:Book[] = catalog.map(book=>({...book,published:true,sections:book.sections.map(section=>({
  ...section,paragraphs:section.paragraphs.map(p=>({id:p.id,number:p.number,title:p.title,first_page:p.firstPage,
    last_page:p.lastPage,count:starterTopics[p.id]?.count ?? 0,summary:starterTopics[p.id]?.summary ?? '',published:true}))
}))}));
export const emptyProgress: Progress = {tests:0,answers:0,accuracy:null,streak:0,mistakes:0,history:[],topics:[],achievements:[]};

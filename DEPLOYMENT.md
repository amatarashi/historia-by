# Развёртывание

## 1. Telegram

1. Откройте [BotFather](https://t.me/BotFather), вызовите `/newbot` и укажите имя **historia.**. Попробуйте `HistoriaBYBot`. Ответ публичной страницы t.me сам по себе не подтверждает доступность имени. Варианты для проверки в BotFather — `HistoriaStudyBot`, `Historia10_11Bot`.
2. Сохраните выданный токен локально. Получите свой числовой Telegram ID из доверенного источника.
3. В BotFather установите `assets/bot-avatar.png` через `/setuserpic`. Через `/setdescription` укажите «Тесты по истории Беларуси и всемирной истории для 10–11 классов. Выбирай параграф, проходи тесты и следи за прогрессом.»
4. Для `/setabouttext` используйте «История ближе, чем кажется. Бесплатные тесты для 10–11 классов.»

Текст для `/setcommands`:

```text
start - Начать
app - Открыть historia.
profile - Мой профиль
stats - Мой прогресс
help - Справка
about - О проекте
```

## 2. Supabase

1. Создайте бесплатный проект в своей организации Supabase и установите Supabase CLI. Войдите командой `supabase login`.
2. Выполните `supabase link --project-ref PROJECT_REF` и `supabase db push`.
3. Из папки проекта выполните `npm run content:seed`. В SQL Editor Supabase запустите файл `content/private/import.sql`. Он заполняет каталог и добавляет отсутствующие идентификаторы вопросов. Для обновления опубликованного контента используйте панель владельца.
4. Установите секреты Edge Functions средствами Supabase Dashboard или `supabase secrets set --env-file PATH_TO_LOCAL_FILE`. Файл держите вне Git.

| Переменная | Значение |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Токен BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Случайная строка из 32+ символов `A–Z a–z 0–9 _ -` |
| `OWNER_TELEGRAM_ID` | Числовой Telegram ID владельца |
| `WEB_APP_URL` | Основной HTTPS URL GitHub Pages, включая путь проекта |
| `DEV_ORIGIN` | Необязательный origin браузера для локальной проверки |

Supabase автоматически задаёт `SUPABASE_URL` и `SUPABASE_SERVICE_ROLE_KEY`. Разверните функции командами `supabase functions deploy api` и `supabase functions deploy bot`. Верификация JWT отключена настройками функций, поскольку Telegram-запросы проверяются внутри функций.

## 3. GitHub Pages

В репозитории откройте **Settings → Pages**, источник **GitHub Actions**. В **Settings → Secrets and variables → Actions → Variables** добавьте `VITE_API_URL` со значением `https://PROJECT_REF.supabase.co/functions/v1/api`. Запустите **Test and publish Pages** вручную после изменения переменной. Проверьте URL страницы в последнем успешном deployment.

## 4. Webhook и запуск

Задайте секреты в локальном PowerShell-сеансе и подставьте URL в следующих командах. В ответе Telegram ожидается `ok: true`.

```powershell
$historiaApi = "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN"
$historiaWebhook = 'https://PROJECT_REF.supabase.co/functions/v1/bot'
$historiaPages = 'https://GITHUB_OWNER.github.io/GITHUB_REPOSITORY/'
$historiaBody = @{
  url = $historiaWebhook
  secret_token = $env:TELEGRAM_WEBHOOK_SECRET
  allowed_updates = @('message')
  drop_pending_updates = $false
} | ConvertTo-Json -Compress
Invoke-RestMethod "$historiaApi/setWebhook" -Method Post -ContentType 'application/json' -Body $historiaBody
$historiaMenu = @{
  menu_button = @{ type = 'web_app'; text = 'Открыть historia.'; web_app = @{ url = $historiaPages } }
} | ConvertTo-Json -Depth 4 -Compress
Invoke-RestMethod "$historiaApi/setChatMenuButton" -Method Post -ContentType 'application/json' -Body $historiaMenu
Invoke-RestMethod "$historiaApi/getWebhookInfo"
```

В BotFather в настройках бота также можно включить Main Mini App с тем же HTTPS URL. Через `/start` проверьте кнопку, авторизацию, оба варианта, перезагрузку, результат и удаление тестового аккаунта. Повторите в Telegram для Android, iOS, Desktop и Web. Для проверки доступа из Беларуси используйте реальную местную сеть без VPN, откройте Mini App и отправьте ответ. При ограничениях проверяйте доступ к frontend и API отдельно. Для проблем с GitHub Pages рассмотрите другой статический хостинг вроде Cloudflare Pages после проверки из местной сети.

## Бесплатные лимиты

Supabase Free на дату проверки предлагает 500 МБ БД, 5 ГБ исходящего трафика плюс 5 ГБ кешированного, до двух активных проектов и паузу после недели бездействия. GitHub Pages для публичного репозитория ограничивает размер опубликованного сайта 1 ГБ и применяет мягкий предел трафика 100 ГБ в месяц. [Supabase Pricing](https://supabase.com/pricing) · [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

import { defineConfig,devices } from '@playwright/test';

export default defineConfig({
  testDir:'./tests/browser',
  workers:1,
  use:{...devices['iPhone 13'],browserName:'chromium',channel:process.env.HISTORIA_USE_SYSTEM_CHROME==='1'?'chrome':undefined,baseURL:'http://127.0.0.1:4173',trace:'retain-on-failure'},
  webServer:{
    command:'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    env:{VITE_API_URL:'https://historia.test/api'},url:'http://127.0.0.1:4173',
    reuseExistingServer:false,
  },
});

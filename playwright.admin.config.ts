import { defineConfig, devices } from '@playwright/test'
import config from './playwright.config'

const baseURL = 'http://127.0.0.1:5174'

export default defineConfig({
  ...config,
  use: { ...config.use, baseURL },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      VITE_SUPABASE_URL: 'http://127.0.0.1:55531',
      VITE_SUPABASE_ANON_KEY: 'placeholder',
    },
  },
  testMatch: [
    '**/admin-queue.spec.ts',
    '**/admin-content.spec.ts',
    '**/visit-lifecycle.spec.ts',
    '**/admin-menu-mobile.spec.ts',
    '**/admin-management.spec.ts',
    '**/admin-workspace.spec.ts',
  ],
  projects: [
    { name: 'Admin mobile', use: { ...devices['Pixel 5'], viewport: { width: 425, height: 812 } } },
    { name: 'Admin tablet', use: { ...devices['Pixel 5'], viewport: { width: 820, height: 1180 } } },
  ],
})

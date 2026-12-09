/* eslint-disable perfectionist/sort-imports -- the reset and the base styles go first, so the themes, which the pages import, come after them */
import '@unocss/reset/tailwind.css'
import './main.css'
import 'uno.css'
import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import routes from '~pages'
import App from './App.vue'
import { basePath } from './env'
import { useSekiso } from './sekiso/renderer'
/* eslint-enable perfectionist/sort-imports */

const router = createRouter({
  history: createWebHistory(basePath),
  routes,
  // On mobile the document scrolls, so reset it on a new page,
  // but keep it when only the query changes (search, icon dialog)
  scrollBehavior(to, from) {
    return to.path !== from.path
      ? { top: 0 }
      : false
  },
})

router.beforeEach((to) => {
  // Strip the former URL filter from old links without changing the saved preference.
  const { license, ...query } = to.query
  if (license !== undefined) {
    return {
      path: to.path,
      query,
      hash: to.hash,
    }
  }
})

if (PWA) {
  router.isReady().then(async () => {
    const { registerSW } = await import('virtual:pwa-register')
    registerSW({ immediate: true })
  })
}

const { wrap } = useSekiso(router)
const app = createApp(wrap(App))
app.use(router)

// Tools for AI agents in the browser, see `src/utils/agent-tools.ts`
if ('modelContext' in document || 'modelContext' in navigator)
  import('./utils/agent-tools').then(({ registerAgentTools }) => registerAgentTools(router))
app.mount('#app')

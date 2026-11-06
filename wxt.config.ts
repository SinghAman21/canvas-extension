import { defineConfig } from 'wxt'

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Canvasmith',
    description: 'A visible diagram agent for the editor already open in your tab.',
    version: '0.1.0',
    minimum_chrome_version: '116',
    action: { default_title: 'Open Canvasmith' },
    permissions: ['activeTab', 'scripting', 'storage', 'debugger', 'sidePanel'],
    host_permissions: [
      'https://excalidraw.com/*',
      'https://www.tldraw.com/*',
      'https://tldraw.com/*',
      'https://app.diagrams.net/*',
      'https://api.openai.com/*',
      'https://api.anthropic.com/*',
      'https://generativelanguage.googleapis.com/*',
      'https://api.groq.com/*',
      'https://api.x.ai/*'
    ]
  }
})

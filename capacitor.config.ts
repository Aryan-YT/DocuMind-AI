import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.documind.ai',
  appName: 'DocuMind AI',
  webDir: 'dist',
  android: {
    backgroundColor: '#f7f8fb',
    allowMixedContent: false,
  },
}

export default config

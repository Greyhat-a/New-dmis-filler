import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'ug.go.mglsd.dmisscan',
  appName: 'DMIS Scan',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
}

export default config

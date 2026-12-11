import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.pookalories.app',
  appName: 'Pookalories',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  plugins: {
    CapacitorUpdater: {
      appId: 'de.pookalories.app',
      autoUpdate: 'off',
      appReadyTimeout: 20000,
      version: '0.10.5',
      resetWhenUpdate: false,
    },
  },
};

export default config;

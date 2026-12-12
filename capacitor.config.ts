import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.pookalories.app',
  appName: 'Pookalories',
  webDir: 'dist',
  server: { androidScheme: 'https' },
};

export default config;

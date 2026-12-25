import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.redreishi.jobseal',
  appName: 'JobSeal',
  webDir: 'dist',
  backgroundColor: '#06143d',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' },
};

export default config;

// App IDs and SDK client tokens are public native configuration. App secrets
// belong exclusively to the backend environment.
export default ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  const facebookAppId = process.env.EXPO_PUBLIC_FACEBOOK_APP_ID?.trim() || '1559212956245733';
  const facebookClientToken = process.env.FACEBOOK_CLIENT_TOKEN?.trim();
  const plugins = (config.plugins || []).filter(plugin => ![
    '@react-native-google-signin/google-signin', 'react-native-fbsdk-next', 'expo-dev-client',
  ].includes(Array.isArray(plugin) ? plugin[0] : plugin));
  plugins.push(['expo-dev-client', { launchMode: 'most-recent' }]);
  if (iosClientId) plugins.push(['@react-native-google-signin/google-signin', {
    iosUrlScheme: `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}`,
  }]);
  if (facebookClientToken) plugins.push(['react-native-fbsdk-next', {
    appID: facebookAppId, clientToken: facebookClientToken, displayName: 'HALMBOOK',
    scheme: `fb${facebookAppId}`, isAutoInitEnabled: false,
    autoLogAppEventsEnabled: false, advertiserIDCollectionEnabled: false,
    iosUserTrackingPermission: false,
  }]);
  return {
    ...config, owner: 'antran04', scheme: 'halmbook', plugins,
    android: { ...config.android, package: process.env.ANDROID_APP_ID || 'com.halmbook.app' },
    ios: { ...config.ios, bundleIdentifier: process.env.IOS_BUNDLE_IDENTIFIER || 'com.halmbook.app' },
    extra: { ...config.extra, socialAuth: { facebookAppId, facebookConfigured: Boolean(facebookClientToken) } },
  };
};

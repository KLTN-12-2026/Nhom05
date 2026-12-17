const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');

function harness({ platform = 'android', expoGo = false, google, facebook, backend } = {}) {
  const calls = [], stored = new Map(), modules = {};
  const mocks = {
    'expo-constants': { default: { executionEnvironment: expoGo ? 'storeClient' : 'bare', expoConfig: { extra: { socialAuth: { facebookAppId: 'app-id', facebookConfigured: true } } } }, __esModule: true },
    'react-native': { Platform: { OS: platform } },
    'expo-crypto': { randomUUID: () => 'random-nonce' },
    '@react-native-google-signin/google-signin': { GoogleSignin: google, statusCodes: { SIGN_IN_CANCELLED: 'cancel', IN_PROGRESS: 'busy', PLAY_SERVICES_NOT_AVAILABLE: 'play' } },
    'react-native-fbsdk-next': facebook,
    './apiService': { API_BASE_URL: 'http://192.168.1.5:8082' },
    '@react-native-async-storage/async-storage': { multiSet: async pairs => pairs.forEach(([key, value]) => stored.set(key, value)) },
    axios: { post: async (url, payload) => { calls.push({ url, payload }); return { data: backend || { systemToken: 'Bearer local-jwt', account: { username: 'reader', role: 'USER' }, customer: { email: 'reader@example.com', customerName: 'Reader' } } }; } },
  };
  const load = name => {
    if (name in mocks) return mocks[name];
    if (name === './socialProviders') name = './socialProviders.native';
    if (modules[name]) return modules[name];
    const source = fs.readFileSync(path.join(__dirname, '../src/ux-ui', name + '.ts'), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const context = { exports: {}, require: load, process: { env: { EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web-client', EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: 'ios-client' } }, console };
    vm.runInNewContext(code, context);
    return modules[name] = context.exports;
  };
  return { auth: load('./authService'), native: load('./socialProviders.native'), calls, stored, mocks, load };
}
function google(result) { return { configure() {}, hasPlayServices: async () => true, signIn: async () => result }; }
function facebook() {
  return { Settings: { setAppID() {}, setGraphAPIVersion() {}, initializeSDK() {} }, LoginManager: { logInWithPermissions: async () => ({ isCancelled: false }) }, AccessToken: { getCurrentAccessToken: async () => ({ accessToken: 'fb-access' }) }, AuthenticationToken: { getAuthenticationTokenIOS: async () => ({ authenticationToken: 'fb-identity' }) } };
}
test('Google sends only ID token to local BE and stores system JWT', async () => {
  const h = harness({ google: google({ type: 'success', data: { idToken: 'google-identity' } }) });
  const result = await h.auth.loginWithGoogleOAuth();
  assert.equal(result.session.accessToken, 'local-jwt');
  assert.equal(h.stored.get('userToken'), 'local-jwt');
  assert.equal(JSON.stringify(h.calls), JSON.stringify([{ url: 'http://192.168.1.5:8082/api/auth/google', payload: { idToken: 'google-identity' } }]));
});
test('real Google cancellation does not call backend', async () => {
  const h = harness({ google: google({ type: 'cancelled' }) });
  assert.equal((await h.auth.loginWithGoogleOAuth()).cancelled, true);
  assert.equal(h.calls.length, 0);
});
test('Google SDK failure is reported rather than treated as cancellation', async () => {
  const sdk = google(); sdk.signIn = async () => { throw { code: '10' }; };
  const h = harness({ google: sdk });
  await assert.rejects(h.auth.loginWithGoogleOAuth(), error => error.code === 'GOOGLE_CONFIG_INVALID');
  assert.equal(h.calls.length, 0);
});
test('Expo Go gives a Development Build instruction before loading native SDK', async () => {
  const h = harness({ expoGo: true });
  await assert.rejects(h.native.requestGoogleCredential(), error => error.code === 'NATIVE_BUILD_REQUIRED');
  await assert.rejects(h.native.requestFacebookCredential(), error => error.code === 'NATIVE_BUILD_REQUIRED');
});
test('Android Facebook sends Graph access token', async () => {
  const h = harness({ facebook: facebook() });
  await h.auth.loginWithFacebookOAuth();
  assert.equal(JSON.stringify(h.calls[0].payload), JSON.stringify({ token: 'fb-access' }));
});
test('iOS Facebook Limited Login sends identity token and exact nonce', async () => {
  const sdk = facebook(); let args;
  sdk.LoginManager.logInWithPermissions = async (...a) => { args = a; return { isCancelled: false }; };
  const h = harness({ platform: 'ios', facebook: sdk });
  await h.auth.loginWithFacebookOAuth();
  assert.equal(args[1], 'limited'); assert.equal(args[2], 'random-nonce');
  assert.equal(JSON.stringify(h.calls[0].payload), JSON.stringify({ authenticationToken: 'fb-identity', nonce: 'random-nonce' }));
});
test('missing Facebook client configuration fails before SDK call', async () => {
  const h = harness(); h.mocks['expo-constants'].default.expoConfig.extra.socialAuth.facebookConfigured = false;
  await assert.rejects(h.native.requestFacebookCredential(), error => error.code === 'FACEBOOK_CONFIG_MISSING');
});
test('provider errors do not expose raw server messages or tokens', () => {
  const h = harness();
  const message = h.auth.getSocialAuthErrorMessage({ response: { data: { error: 'INVALID_SOCIAL_TOKEN', message: 'sensitive-provider-url' } } });
  assert.match(message, /hết hạn/); assert.doesNotMatch(message, /sensitive/);
});
test('web preview explains that native sign-in needs installed build', async () => {
  const h = harness();
  await assert.rejects(h.load('./socialProviders.web').requestGoogleCredential(), error => error.code === 'NATIVE_BUILD_REQUIRED');
});

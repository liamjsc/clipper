// Serves the mock of Google's OAuth and YouTube upload endpoints (src/lib/server/google-mock.ts)
// for a dev server, so Connect and Upload work with no Google account. Run from the repo root:
//   node --experimental-strip-types scripts/mock-google.mjs [port] [--private] [--drop 1,3] [--deny]
// --private sets every upload private, as YouTube does for an unverified project. --drop makes
// those chunks (from 0) keep half their bytes and answer 503 once. --deny cancels every sign-in.
// Start the server with CLIPPER_GOOGLE=<the URL it prints> and CLIPPER_SETTINGS=<a scratch file>,
// save the client ID and secret it prints in Settings, and press Connect.
// GET <url>/mock/videos lists each upload with its size and SHA-256.
import { startGoogleMock } from '../src/lib/server/google-mock.ts';

const args = process.argv.slice(2);
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? 5199);
const drop = args.includes('--drop') ? args[args.indexOf('--drop') + 1].split(',').map(Number) : [];
const mock = await startGoogleMock({ forcePrivacy: args.includes('--private') ? 'private' : null, dropChunks: drop, deny: args.includes('--deny') }, port);
console.log(`Mock Google at ${mock.url}`);
console.log('Client ID: mock-client.apps.googleusercontent.com');
console.log('Client secret: mock-secret');

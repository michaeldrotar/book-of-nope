import { convexToJson, jsonToConvex } from 'convex/values';
import { build, preview } from 'vite';

const DATABASE = 'https://database.test';
// Clerk's development copy, which the studio's sign-in script uses on this computer.
export const CLERK = 'https://*.clerk.accounts.dev/**';

// Runs the built site with a stand-in for the database, so a test needs no accounts. `answers` has a function for each query,
// and test/maps.test.js and test/lists.test.js cover what the real database answers. Gives a way to read the site's address.
export function standIn(test, answers) {
  let server, site;
  test.beforeAll(async ({}, testInfo) => {
    const define = { 'import.meta.env.VITE_CONVEX_URL': JSON.stringify(DATABASE) };
    const options = { logLevel: 'silent', define, build: { outDir: testInfo.outputPath('site') } };
    await build(options);
    server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
    site = server.resolvedUrls.local[0].replace(/\/$/, '');
  });
  test.afterAll(() => server?.close());
  test.beforeEach(({ context }) => answer(context, answers));
  return () => site;
}
// Answers what a browser asks the database. Each answer also gets the ID of whoever `signInAs` signed in.
export async function answer(context, answers) {
  await context.route(CLERK, route => route.abort());
  await context.route(`${DATABASE}/**`, async route => {
    const { path, args: [args] } = route.request().postDataJSON(), user = route.request().headers().authorization?.replace('Bearer ', '');
    const headers = { 'access-control-allow-origin': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers });
    try { return await route.fulfill({ json: { status: 'success', value: convexToJson(await answers[path](jsonToConvex(args), user) ?? null), logLines: [] }, headers }); }
    catch (error) {
      // A refusal that the page gets to show.
      if (typeof error.data !== 'string') throw error;
      return route.fulfill({ json: { status: 'error', errorMessage: 'Refused', errorData: error.data, logLines: [] }, headers });
    }
  });
}
// Stands in for Clerk, with `user` signed in from the next page on, or nobody.
export async function signInAs(context, user, url) {
  await context.unroute(CLERK);
  // Clerk leaves this cookie while someone is signed in.
  await context.addCookies([{ name: '__client_uat', value: user ? '1' : '0', url }]);
  const who = JSON.stringify(user && { id: user });
  await context.route(CLERK, route => route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: `{
    const user = ${who};
    window.Clerk = { user, session: user && { user, getToken: async () => user.id }, async load() {}, addListener() {}, mountUserButton() {} };
  }` }));
}
// Makes browsers where `user` is signed in, one for each device, and closes them after the test. An open one would write to the next test's database.
export function openDevices(test, answers, site) {
  let open = [];
  test.afterEach(async () => { for (const context of open) await context.close(); open = []; });
  return async (browser, user) => {
    const context = await browser.newContext();
    open.push(context);
    await answer(context, answers);
    await signInAs(context, user, site());
    return context.newPage();
  };
}
// Cuts off the functions of the database that start with `name`. Gives a way to bring them back.
export async function cutOff(context, name) {
  const everything = '**/api/*', fail = route => route.request().postDataJSON()?.path.startsWith(name) ? route.abort() : route.fallback();
  await context.route(everything, fail);
  return () => context.unroute(everything, fail);
}
// A screenful of a listing, with `next` as the cursor of another one.
export const screenful = (items, next) => ({ page: items, isDone: !next, continueCursor: next ?? '' });

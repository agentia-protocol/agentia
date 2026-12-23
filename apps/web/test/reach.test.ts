/** Fetching what strangers type in, without being turned against the network this runs in. */
import { afterAll, expect, test } from 'bun:test';
import { isPublic, openFetch, openReach } from '../server/reach.ts';

const hits: string[] = [];
const inside = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(r) {
    const { pathname } = new URL(r.url);
    hits.push(pathname);
    if (pathname === '/moved') return Response.redirect('http://127.0.0.1/secret');
    if (pathname === '/huge') return new Response('x'.repeat(400_000));
    if (pathname === '/said') return r.text().then((t) => new Response(`${r.headers.get('content-type')} ${t}`));
    if (pathname === '/slow') return new Promise<Response>(() => {});
    return Response.json({ fine: true });
  },
});
afterAll(() => inside.stop(true));

test('which addresses are public', () => {
  for (const a of ['93.184.215.14', '1.1.1.1', '2606:4700::1111']) expect([a, isPublic(a)]).toEqual([a, true]);
  for (const a of [
    '127.0.0.1',
    '10.1.2.3',
    '100.64.0.1',
    '169.254.169.254',
    '172.31.0.1',
    '192.168.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    '2002:a00:1::',
    '2001:db8::1',
    'nonsense',
  ])
    expect([a, isPublic(a)]).toEqual([a, false]);
});
test('a name that leads inside is refused, and nothing inside is asked', async () => {
  for (const found of [['127.0.0.1'], ['93.184.215.14', '10.0.0.1'], ['::1'], []]) {
    const reach = openReach({
      find: async () => found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    });
    await expect(reach(`https://home.example:${inside.port}/`)).rejects.toMatchObject({ why: 'private' });
  }
  const reach = openReach();
  for (const url of [
    `https://127.0.0.1:${inside.port}/`,
    'https://0x7f.1/',
    'https://2130706433/',
    'https://[::ffff:127.0.0.1]/',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/',
  ])
    await expect(reach(url)).rejects.toMatchObject({ why: 'private' });
  await expect(reach('http://home.example/')).rejects.toMatchObject({ why: 'insecure' });
  await expect(reach('file:///etc/passwd')).rejects.toMatchObject({ why: 'insecure' });
  expect(hits).toEqual([]);
});
test('no redirects, and no more than it can use', async () => {
  const reach = openReach({ allowLocal: true, timeoutMs: 300 });
  const at = `http://127.0.0.1:${inside.port}`;
  expect(await reach(`${at}/`)).toMatchObject({ status: 200, body: { fine: true } });
  expect((await reach(`${at}/moved`)).status).toBe(302);
  expect(hits).not.toContain('/secret');
  await expect(reach(`${at}/huge`)).rejects.toMatchObject({ why: 'silent' });
  await expect(reach(`${at}/slow`)).rejects.toMatchObject({ why: 'silent' });
});
test('the fetch for longer answers is held to the same', async () => {
  const at = `http://127.0.0.1:${inside.port}`;
  await expect(openFetch()(`https://127.0.0.1:${inside.port}/`)).rejects.toMatchObject({ why: 'private' });
  const inward = openFetch({ find: async () => [{ address: '10.0.0.1', family: 4 }] });
  await expect(inward('https://home.example/')).rejects.toMatchObject({ why: 'private' });
  const get = openFetch({ allowLocal: true, timeoutMs: 300 });
  expect(await (await get(`${at}/said`, { method: 'POST', body: new URLSearchParams({ a: 'é' }) })).text()).toBe(
    'application/x-www-form-urlencoded a=%C3%A9',
  );
  await expect(get(`${at}/moved`)).rejects.toMatchObject({ why: 'silent' });
  expect(hits).not.toContain('/secret');
  await expect(get(`${at}/slow`)).rejects.toMatchObject({ why: 'silent' });
  // it comes as it is read, and can be left halfway
  const huge = (await get(`${at}/huge`)).body!.getReader();
  expect((await huge.read()).value!.length).toBeLessThanOrEqual(400_000);
  await huge.cancel();
});

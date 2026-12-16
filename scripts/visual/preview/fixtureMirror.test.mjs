import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { fixtureMirror } from '../../../apps/textscene-web/scripts/fixtureMirror.mjs';
import { fixtureFileUrl } from '../../../apps/textscene-web/src/corpusRoot.ts';

describe.each([
  ['configureServer', 'public', '/'],
  ['configurePreviewServer', 'built', '/app/'],
])('fixture mirror through %s', (hook, folder, rawBase) => {
  function install(root, publicDir) {
    const config = { root, publicDir, rawBase, build: { outDir: 'built' } };
    const use = vi.fn();
    fixtureMirror()[hook]({ config, middlewares: { use } });
    return use.mock.calls[0]?.[0];
  }

  function setup(listing, link) {
    const temp = mkdtempSync(join(tmpdir(), 'fixture-mirror-'));
    onTestFinished(() => rmSync(temp, { recursive: true, force: true }));
    const root = join(temp, 'root');
    mkdirSync(root);
    if (link) symlinkSync(root, join(temp, link), 'junction');
    const directory = join(root, folder);
    const mirror = join(directory, 'fixtures');
    function copyFixtures(files) {
      for (const [path, names] of Object.entries(files)) {
        mkdirSync(join(mirror, path), { recursive: true });
        for (const name of names) writeFileSync(join(mirror, path, name), name);
      }
      writeFileSync(join(directory, 'fixtures-listing.json'), JSON.stringify(files));
    }
    if (listing) copyFixtures(listing);
    const checkout = link ? join(temp, link) : root;
    const serve = install(checkout, join(checkout, 'public'));

    async function requestUrl(path, method = 'GET') {
      const response = {
        writeHead(status, headers) {
          this.status = status;
          this.headers = headers;
          return this;
        },
        end(body) {
          this.text = body?.toString();
        },
      };
      await serve({ method, url: rawBase.slice(0, -1) + path + '?v=1' }, response, (error) => {
        if (error) throw error;
        // Vite's static file lookup for the ordinary paths the plugin passes through.
        response.vite = true;
        response.text = readFileSync(join(directory, decodeURI(path)), 'utf8');
      });
      return response;
    }
    const request = (file, method) => requestUrl(fixtureFileUrl(file), method);
    return { request, requestUrl, mirror, copyFixtures };
  }

  it('installs no middleware on the public site', () => {
    expect(install(tmpdir(), false)).toBeUndefined();
  });

  it('keeps literal files distinct from their percent-looking twins across corpus roots', async () => {
    const listing = {
      '': ['20+roughness.tres', '20%2Broughness.tres', 'Æ blå #1%.tres', 'Æ blå %231%.tres'],
      'demos/2d/mønstér': ['A&B.tres', '2=b.tres', 'a@b.tres', 'A,B.tres', 'x;z.tres', 'x$z.tres'],
      'games/ø+': ['# sky.tscn', '%23 sky.tscn'],
    };
    const { request } = setup(listing);
    for (const [path, names] of Object.entries(listing))
      for (const name of names) expect((await request(path ? path + '/' + name : name)).text).toBe(name);
    expect(await request('20%2Broughness.tres')).toMatchObject({ vite: true });
  });

  it('refuses a missing name even if Vite could serve its twin', async () => {
    const { request } = setup({ '': ['missing%2B.tres'] });
    expect(await request('missing+.tres')).toMatchObject({ status: 404 });
  });

  it('serves reserved names through a linked checkout', async () => {
    const { request } = setup({ '': ['a+b.tres'] }, 'linked');
    expect(await request('a+b.tres')).toMatchObject({ status: 200, text: 'a+b.tres' });
  });

  it('refuses a listed path whose folder points outside the mirror', async () => {
    const { request, mirror } = setup({ linked: ['a+b.tres'] });
    rmSync(join(mirror, 'linked'), { recursive: true });
    symlinkSync(join(mirror, '..'), join(mirror, 'linked'), 'junction');
    writeFileSync(join(mirror, '..', 'a+b.tres'), 'outside');
    expect(await request('linked/a+b.tres')).toMatchObject({ status: 404 });
  });

  it('accepts lowercase escapes without folding the case of literal names', async () => {
    const { requestUrl } = setup({ '': ['a+b.tres', 'æ#b.tres', 'A%2b+.tres'] });
    const get = (name) => requestUrl(fixtureFileUrl('') + name);
    expect((await get('a%2bb.tres')).text).toBe('a+b.tres');
    expect((await get('%c3%a6%23b.tres')).text).toBe('æ#b.tres');
    expect((await get('A%252b%2b.tres')).text).toBe('A%2b+.tres');
    expect(await get('A%252B%2b.tres')).toMatchObject({ status: 404 });
    expect(await get('A%2bb.tres')).toMatchObject({ status: 404 });
  });

  it('picks up a listing first generated after the server starts', async () => {
    const { request, copyFixtures } = setup();
    expect(await request('+after.tres')).toMatchObject({ status: 404 });
    copyFixtures({ '': ['+after.tres'] });
    expect((await request('+after.tres')).text).toBe('+after.tres');
  });

  it('serves a newly listed file after repeated misses', async () => {
    const { request, copyFixtures } = setup({ '': ['one+.tres'] });
    const added = 'mønstér/fresh&in.tres';
    expect(await request(added)).toMatchObject({ status: 404 });
    expect(await request(added, 'HEAD')).toMatchObject({ status: 404 });
    copyFixtures({ '': ['one+.tres'], mønstér: ['fresh&in.tres'] });
    expect(await request(added, 'HEAD')).toMatchObject({ status: 200, text: undefined });
    expect((await request(added)).text).toBe('fresh&in.tres');
  });

  it('retires renamed and removed entries even when the old files remain on disk', async () => {
    const { request, copyFixtures } = setup({ '': ['old#.tres', '+remove.tres'] });
    expect((await request('old#.tres')).text).toBe('old#.tres');
    copyFixtures({ '': ['new#.tres'] });
    expect(await request('old#.tres')).toMatchObject({ status: 404 });
    expect(await request('+remove.tres', 'HEAD')).toMatchObject({ status: 404 });
    expect((await request('new#.tres')).text).toBe('new#.tres');
  });

  it('reads the current bytes after a save and reports a deletion', async () => {
    const name = 'Æ blå #1%.tres';
    const { request, mirror } = setup({ '': [name] });
    expect((await request(name)).text).toBe(name);
    writeFileSync(join(mirror, name), 'updated');
    expect((await request(name)).text).toBe('updated');
    rmSync(join(mirror, name));
    expect(await request(name)).toMatchObject({ status: 404 });
  });

  it('sends the literal file length and no bytes on HEAD', async () => {
    const name = 'Æ blå #1%.tres';
    const { request } = setup({ '': [name] });
    expect(await request(name, 'HEAD')).toMatchObject({
      status: 200,
      headers: { 'Content-Length': Buffer.byteLength(name) },
      text: undefined,
    });
  });
});

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  function setup(listing) {
    const root = mkdtempSync(join(tmpdir(), 'fixture-mirror-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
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
    const serve = install(root, join(root, 'public'));

    async function request(file, method = 'GET') {
      const path = fixtureFileUrl(file);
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
    return { request, mirror, copyFixtures };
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

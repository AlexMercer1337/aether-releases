import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from './release-history.mjs';
import { RELEASE_REPO, describeRelease, compareVersions, parseVersion } from './sync-site-release.mjs';
const { selectHistory, validateHistory, renderHistory, fetchHistory, refreshHistory } = createHistory({ releaseRepo: RELEASE_REPO, describeRelease, compareVersions, parseVersion });

const checkedAt = '2026-12-05T12:00:00Z';
const template = '<p id="history-updated">Saved history</p><!-- release-history:start --><p>Fallback</p><!-- release-history:end -->';
function fixture(version) {
  const tag = `v${version}`;
  const filename = `Aether_${version}_x64-setup.exe`;
  const base = `https://github.com/AlexMercer1337/aether-releases/releases/download/${tag}/`;
  return {
    tag_name: tag, draft: false, prerelease: version.includes('beta.'), published_at: checkedAt,
    html_url: `https://github.com/AlexMercer1337/aether-releases/releases/tag/${tag}`,
    body: '# Aether\n\nТестовый выпуск для Windows x64.\n\nЗанятия и заметки\n\n- Сохранение прогресса',
    assets: [filename, 'SHA256SUMS.txt', 'latest.json', 'release-notes.md', `${filename}.sig`].map(name => ({
      name, size: 64, state: 'uploaded', digest: 'sha256:' + 'a'.repeat(64), browser_download_url: base + name,
    })),
  };
}

test('orders versions numerically, keeps stable releases and removes duplicates', () => {
  const result = selectHistory(['0.1.0-beta.9', '0.1.0-beta.10', '0.1.0', '0.1.0-beta.10', '0.1.0-beta.8'].map(fixture), checkedAt);
  assert.deepEqual(result.releases.map(x => x.version), ['0.1.0', '0.1.0-beta.10', '0.1.0-beta.9']);
});

test('excludes drafts, channels, incomplete packages and external release URLs', () => {
  const draft = { ...fixture('0.1.0-beta.30'), draft: true };
  const channel = { ...fixture('0.1.0-beta.31'), tag_name: 'closed-beta-channel' };
  const partial = { ...fixture('0.1.0-beta.32'), assets: [] };
  const external = { ...fixture('0.1.0-beta.33'), html_url: 'https://example.com/release' };
  assert.deepEqual(selectHistory([draft, channel, partial, external, fixture('0.1.0-beta.29')], checkedAt).releases.map(x => x.version), ['0.1.0-beta.29']);
  assert.throws(() => selectHistory([draft, channel, partial, external], checkedAt));
});

test('escapes remote text and leaves links restricted to the public repository', () => {
  const release = fixture('0.1.0-beta.32');
  release.body = '# Aether\n\n<script>alert(1)</script>\n\n- <img src=x onerror=alert(1)> & text';
  const html = renderHistory(template, selectHistory([release], checkedAt));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<script>') && !html.includes('<img'));
  assert.ok(html.includes('/releases/tag/v0.1.0-beta.32'));
});

test('rejects invalid snapshots and missing template markers', () => {
  const snapshot = selectHistory([fixture('0.1.0-beta.32')], checkedAt);
  assert.throws(() => validateHistory({ ...snapshot, checkedAt: 'bad-date' }));
  assert.throws(() => validateHistory({ ...snapshot, releases: [] }));
  assert.throws(() => renderHistory('<p>Different template</p>', snapshot));
});

test('build-time fetch uses one fixed public endpoint and requests no credentials', async () => {
  const snapshot = await fetchHistory(async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/AlexMercer1337/aether-releases/releases?per_page=30');
    assert.equal(options.redirect, 'error');
    assert.ok(!options.headers.Authorization);
    return new Response(JSON.stringify([fixture('0.1.0-beta.32')]));
  }, checkedAt);
  assert.equal(snapshot.releases[0].version, '0.1.0-beta.32');
});

test('rate limit and invalid JSON leave the supplied fallback snapshot usable', async () => {
  const saved = selectHistory([fixture('0.1.0-beta.31')], checkedAt);
  const before = JSON.stringify(saved);
  await assert.rejects(() => fetchHistory(async () => new Response('', { status: 429 }), checkedAt));
  await assert.rejects(() => fetchHistory(async () => new Response('broken'), checkedAt));
  assert.equal(JSON.stringify(saved), before);
  assert.ok(renderHistory(template, saved).includes('0.1.0-beta.31'));
});

test('unchanged entries preserve the saved check date and exact HTML', () => {
  const snapshot = selectHistory([fixture('0.1.0-beta.32')], checkedAt);
  const saved = renderHistory(template, snapshot);
  assert.deepEqual(refreshHistory(saved, { ...snapshot, checkedAt: '2026-12-06T12:00:00Z' }), { html: saved, status: 'unchanged' });
  assert.equal(refreshHistory(saved, selectHistory([fixture('0.1.0-beta.33')], checkedAt)).status, 'updated');
});

// Shared build-time history logic. No repository write credentials are used here.
import assert from 'node:assert/strict';

export function createHistory({ releaseRepo: RELEASE_REPO, describeRelease, compareVersions, parseVersion }) {
  const endpoint = `https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=30`;
  const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

  function selectHistory(releases, checkedAt = new Date().toISOString()) {
    assert.ok(Array.isArray(releases) && releases.length <= 100, 'Expected a bounded release list');
    const entries = [];
    for (const release of releases) {
      let info;
      try { info = describeRelease(release); }
      catch { continue; } // Drafts, channels and incomplete public releases are excluded.
      const lines = String(release.body ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const title = lines.find(line => !/^#\s+Aether\b/.test(line) && !/^Тестовый выпуск/.test(line) && !/^[-*]\s/.test(line));
      const summary = lines.find(line => /^[-*]\s+/.test(line));
      entries.push({
        version: info.version, tag: info.tag, publishedAt: info.publishedAt, url: info.releaseUrl,
        title: (title?.replace(/^#{1,6}\s+/, '') || 'Изменения приложения').slice(0, 100),
        summary: (summary?.replace(/^[-*]\s+/, '') || 'Подробности доступны в примечаниях выпуска.').slice(0, 280),
      });
    }
    entries.sort((a, b) => compareVersions(b.version, a.version));
    const seen = new Set();
    const unique = entries.filter(entry => {
      if (seen.has(entry.version)) return false;
      seen.add(entry.version);
      return true;
    });
    const snapshot = { schema: 1, checkedAt, releases: unique.slice(0, 3) };
    validateHistory(snapshot);
    return snapshot;
  }

  function validateHistory(snapshot) {
    assert.equal(snapshot?.schema, 1, 'Invalid history schema');
    assert.ok(typeof snapshot.checkedAt === 'string' && Number.isFinite(Date.parse(snapshot.checkedAt)), 'Invalid history date');
    assert.ok(Array.isArray(snapshot.releases) && snapshot.releases.length > 0 && snapshot.releases.length <= 3, 'Empty or oversized history');
    let previous;
    for (const entry of snapshot.releases) {
      assert.equal(entry.tag, `v${parseVersion(entry.version).version}`);
      assert.equal(entry.url, `https://github.com/${RELEASE_REPO}/releases/tag/${entry.tag}`);
      assert.ok(typeof entry.publishedAt === 'string' && Number.isFinite(Date.parse(entry.publishedAt)));
      assert.ok(typeof entry.title === 'string' && entry.title.length > 0 && entry.title.length <= 100);
      assert.ok(typeof entry.summary === 'string' && entry.summary.length > 0 && entry.summary.length <= 280);
      if (previous) assert.ok(compareVersions(previous, entry.version) > 0, 'History must have unique descending versions');
      previous = entry.version;
    }
    return snapshot;
  }

  async function fetchHistory(fetcher = fetch, checkedAt = new Date().toISOString()) {
    const response = await fetcher(endpoint, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Aether-site-history' },
      redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    assert.ok(response.ok, `History request returned HTTP ${response.status}`);
    const text = await response.text();
    assert.ok(Buffer.byteLength(text) <= 2 * 1024 * 1024, 'History response is too large');
    return selectHistory(JSON.parse(text), checkedAt);
  }

  function renderHistory(html, snapshot) {
    validateHistory(snapshot);
    const date = value => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value));
    const entries = snapshot.releases.map(entry => `<article class="history-entry"><div class="history-meta"><span>${escape(entry.version)}</span><time datetime="${escape(entry.publishedAt)}">${date(entry.publishedAt)}</time></div><h3>${escape(entry.title)}</h3><p>${escape(entry.summary)}</p><a class="text-link" href="${escape(entry.url)}">Подробности выпуска <span class="visually-hidden">${escape(entry.tag)}</span> <span aria-hidden="true">↗</span></a></article>`).join('\n        ');
    const marker = /<!-- release-history:start -->[\s\S]*?<!-- release-history:end -->/g;
    assert.equal([...html.matchAll(marker)].length, 1, 'Missing or duplicate history markers');
    assert.equal([...html.matchAll(/<p id="history-updated">[\s\S]*?<\/p>/g)].length, 1, 'Missing history status');
    return html.replace(marker, () => `<!-- release-history:start -->\n      <div class="release-history">${entries}</div>\n      <!-- release-history:end -->`)
      .replace(/<p id="history-updated">[\s\S]*?<\/p>/, () => `<p id="history-updated">Выбранные публичные выпуски. Сохранённая подборка проверена ${date(snapshot.checkedAt)}.</p>`);
  }

  function refreshHistory(html, snapshot) {
    const rendered = renderHistory(html, snapshot);
    const marker = /<!-- release-history:start -->[\s\S]*?<!-- release-history:end -->/;
    // Do not change the check date when the actual release entries did not change.
    return marker.exec(html)[0] === marker.exec(rendered)[0]
      ? { html, status: 'unchanged' }
      : { html: rendered, status: 'updated' };
  }
  return { selectHistory, validateHistory, fetchHistory, renderHistory, refreshHistory };
}

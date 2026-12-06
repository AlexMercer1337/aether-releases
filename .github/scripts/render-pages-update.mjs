// Local multi-page adapter; the original renderUpdate contract remains unchanged.
import assert from 'node:assert/strict';
import { renderUpdate, escapeHtml } from './sync-site-release.mjs';
function replaceOne(text, pattern, replacement) {
  assert.equal([...text.matchAll(new RegExp(pattern.source, 'g'))].length, 1, 'Multi-page template mismatch');
  return text.replace(pattern, () => replacement);
}
export function renderPagesUpdate(pages, release, previous = null, now) {
  // Keep the legacy renderer's exact template contract at this boundary.
  const compatibleReleases = pages['releases.html'].replace('<a href="#beta" data-section-link aria-current="page">', '<a href="#beta" data-section-link>');
  const updated = renderUpdate(compatibleReleases, pages['README.md'], release, previous, now);
  if (updated.skipped) return updated;
  let releases = updated.files.find(file => file.path === 'index.html').content;
  releases = releases.replace('Познакомьтесь с интерфейсом выше или изучите условия беты перед установкой.', 'Посмотрите интерфейс на странице «Демо» и изучите условия беты перед установкой.')
    .replace('Познакомьтесь с интерфейсом выше или изучите сведения о выпуске перед установкой.', 'Посмотрите интерфейс на странице «Демо» и изучите сведения о выпуске перед установкой.')
    .replace(/<a href="#beta" data-section-link(?: aria-current="page")?>[^<]+<\/a>/, '<a href="#beta" data-section-link aria-current="page">Скачать</a>')
    .replace(/<a class="button ghost" href="#beta">[\s\S]*?<\/a>/, '<a class="button ghost" href="#beta">К карточке выпуска <span aria-hidden="true">↑</span></a>');
  const status = release.prerelease ? 'Тестовый выпуск для Windows x64' : 'Публичный выпуск для Windows x64';
  const index = replaceOne(pages['index.html'], /<span class="hero-note" data-release-status>[\s\S]*?<\/span>/, `<span class="hero-note" data-release-status>${status}</span>`);
  const systemFaq = releases.match(/<details><summary>Что нужно для запуска\?<\/summary><p>[\s\S]*?<\/p><\/details>/)?.[0];
  assert.ok(systemFaq, 'Missing system FAQ in release page');
  const access = replaceOne(pages['access.html'], /<a class="text-link" data-current-release href="[^"]+">[\s\S]*?<\/a>/, `<a class="text-link" data-current-release href="${escapeHtml(release.releaseUrl)}">Текущий выпуск ${escapeHtml(release.version)} <span aria-hidden="true">↗</span></a>`);
  return { skipped: null, files: [
    { path: 'index.html', content: index }, { path: 'releases.html', content: releases }, { path: 'access.html', content: access },
    ...updated.files.filter(file => file.path !== 'index.html'),
  ] };
}

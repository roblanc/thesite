import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { buildHtmlSlides, coverage, fitBoldPress } from './social_bold_press.mjs';
import { DESIGNS_BY_KIND } from './design_rotation.mjs';

const story = {
  title: 'Filmul „Fjord” al lui Cristian Mungiu, pe lista scurtă pentru Premiile Oscar la mai multe categorii',
  sourcesCount: 19,
  bias: { left: 7, center: 66, right: 27 },
};

it('defaults both scheduled formats to Bold Press', () => {
  expect(DESIGNS_BY_KIND).toEqual({ carousel: ['bold-press'], reel: ['bold-press'] });
});

it('preserves every whole percentage split and rounds fractional inputs to 100', () => {
  for (let left = 0; left <= 100; left++) {
    for (let center = 0; center <= 100 - left; center++) {
      const bias = { left, center, right: 100 - left - center };
      expect(coverage({ bias })).toEqual(bias);
    }
  }
  expect(coverage({ bias: { left: 1, center: 1, right: 1 } })).toEqual({ left: 34, center: 33, right: 33 });
});

it('drops isolated format labels on covers and preserves the attributed excerpt', () => {
  const title = 'BREAKING | ' + story.title;
  const { slide1, slide2 } = buildHtmlSlides({ ...story, title, sources: [{ title }] });
  expect(slide1).toContain(story.title);
  expect(slide1).not.toContain('BREAKING |');
  expect(slide2).toContain(title);
});

it('omits unsupported percentages and preserves source attribution and escaping', () => {
  for (const bias of [undefined, {}, { left: 0, center: 0, right: 0 }, { left: -1, center: 10, right: 5 }]) {
    const { slide1, slide3 } = buildHtmlSlides({ ...story, bias });
    for (const html of [slide1, slide3]) {
      expect(html).toContain('Distribuție indisponibilă');
      expect(html).not.toContain('class="bar"');
    }
  }
  const sources = [{ title: 'Titlu <script> & text', source: { name: 'A & B', bias: 'center-left' } }];
  const { slide2 } = buildHtmlSlides({ ...story, sources });
  expect(slide2).toContain('A &amp; B');
  expect(slide2).toContain('Centru-stânga');
  expect(slide2).toContain('Titlu &lt;script&gt; &amp; text');
  expect(slide2.match(/<article /g)).toHaveLength(1);
});

describe('Bold Press browser layout', () => {
  let browser;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  it.each([false, true])('fits the cover, excerpts and breakdown (TikTok %s)', async tiktok => {
    const page = await browser.newPage({ viewport: { width: 1080, height: tiktok ? 1920 : 1350 } });
    try {
      await page.route('**/*', route => route.request().url().endsWith('first.jpg')
        ? route.abort()
        : route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>' }));
      const sources = ['left', 'center', 'right'].map(bias => ({
        title: bias + ' ' + story.title.repeat(4), source: { name: bias, bias }, imageUrl: 'https://example.org/next.jpg',
      }));
      for (const [left, center, right] of [[1,98,1], [100,0,0], [0,100,0], [0,0,100], [33,34,33]]) {
        const slides = buildHtmlSlides({ ...story, sourcesCount: 123, sources,
          image: 'https://example.org/first.jpg', title: story.title.repeat(4), bias: { left, center, right } }, { tiktok });
        for (const [name, html] of Object.entries(slides)) {
          if (name === 'slide2' && left !== 1) continue;
          await page.setContent(html);
          await page.evaluate(fitBoldPress);
          if (name === 'slide1') {
            expect(await page.locator('img').getAttribute('src')).toContain('next.jpg');
            expect(await page.locator('.lead h1').textContent()).toMatch(/…$/);
            expect(await page.locator('.tint').count()).toBe(1);
          }
          if (name !== 'slide2') {
            expect(await page.locator('strong').allTextContents()).toEqual([left,center,right].map(n => n + '%'));
            expect(await page.locator('body').getAttribute('style')).toBe('--a:' + left + '%;--b:' + (left+center) + '%');
            expect(await page.locator('main').textContent()).toContain('123 de redacții');
          }
          const errors = await page.evaluate(() => {
            const main = document.querySelector('main');
            const safe = main.getBoundingClientRect();
            const out = [];
            for (const node of main.querySelectorAll('h1, p, strong, .bar, header, footer')) {
              const box = node.getBoundingClientRect();
              if (box.top < safe.top - 1 || box.bottom > safe.bottom + 1 ||
                  box.left < safe.left - 1 || box.right > safe.right + 1 || node.scrollWidth > node.clientWidth + 3)
                out.push(node.tagName + '.' + node.className);
            }
            return out;
          });
          expect(errors).toEqual([]);
        }
      }
    } finally {
      await page.close();
    }
  }, 20000);
});

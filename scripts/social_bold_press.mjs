import { readFileSync } from 'node:fs';
import { biasPercentages } from '../shared/ogImage.ts';
import { esc, pickHeadlines, pickImages, storyDate } from './social_v2.mjs';

const camps = [['left', 'Stânga'], ['center', 'Centru'], ['right', 'Dreapta']];

// Embed the two Latin subsets for Romanian, including ș and ț. Cron doesn't need a font CDN.
function face(family, weight, style = 'normal') {
  return ['latin', 'latin-ext'].map(subset => {
    const file = new URL(`./bold-press/${family}-${subset}-${weight}-${style}.woff2`, import.meta.url);
    const range = subset === 'latin' ? '' : 'unicode-range:U+0100-024F,U+1E00-1EFF;';
    return `@font-face{font-family:${family};font-weight:${weight};font-style:${style};
      src:url(data:font/woff2;base64,${readFileSync(file, 'base64')}) format('woff2');${range}}`;
  }).join('');
}
const css = face('source-serif-4', 900) + face('source-serif-4', 900, 'italic')
  + face('plus-jakarta-sans', 800) + readFileSync(new URL('./bold-press/layout.css', import.meta.url), 'utf8');

export function coverage(story) {
  const count = story.sourcesCount ?? story.sources?.length;
  const valid = camps.every(([key]) => Number.isFinite(story.bias?.[key]) && story.bias[key] >= 0);
  const split = valid && count !== 0 ? biasPercentages(story.bias) : null;
  return split && split.left + split.center + split.right === 100 ? split : null;
}

function sourceCount(story) {
  const n = story.sourcesCount ?? story.sources?.length;
  if (!Number.isSafeInteger(n) || n < 0) return '';
  if (n === 1) return '1 redacție';
  const de = n >= 20 && (n % 100 >= 20 || n % 100 === 0);
  return n + (de ? ' de redacții' : ' redacții');
}

function figures(split) {
  if (!split) return '<div class="missing">Distribuție indisponibilă</div>';
  const wide = Object.values(split).includes(100);
  return `<div class="figures">
    <div class="numbers${wide ? ' wide' : ''}">${camps.map(([key,label]) =>
      `<div class="${key}"><strong>${split[key]}%</strong>${label}</div>`).join('')}</div>
    <div class="bar"></div></div>`;
}

function photo(story, split) {
  const [first, ...others] = pickImages(story);
  if (!first) return '';
  return `<div class="photo${split ? ' tint' : ''}">
    <img alt="" src="${esc(first)}" data-next="${esc(JSON.stringify(others))}"
      onerror="const urls=JSON.parse(this.dataset.next);if(!urls.length){this.parentElement.remove()}else{this.src=urls.shift();this.dataset.next=JSON.stringify(urls)}">
  </div>`;
}

// Keep the opening sentence verbatim. Layout fitting may shorten it further with an ellipsis.
function lead(title) {
  const text = title.trim().replace(/\s+/gu, ' ');
  const [first] = new Intl.Segmenter('ro', { granularity: 'sentence' }).segment(text);
  return first && first.segment.trim().length >= 24 ? first.segment.trim() : text;
}

function coverTitle(title) {
  const clean = title.replace(/^(?:BREAKING(?: NEWS)?|UPDATE|VIDEO|FOTO)\s*[|:–-]\s*/iu, '').trim();
  const [first] = clean.split('|');
  return lead(first.trim().length >= 24 ? first : clean || title);
}

function headlines(story) {
  const selected = pickHeadlines(story);
  const seen = new Set();
  const rows = [];
  for (const [camp] of camps) {
    const item = selected[camp];
    const excerpt = item && lead(item.title);
    const key = excerpt?.toLocaleLowerCase('ro');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push(`<article class="${camp}">
      <header><span>${esc(item.outlet)}</span><span>${esc(item.label)}</span></header>
      <div class="quote"><p>${esc(excerpt)}</p></div>
    </article>`);
  }
  return rows.join('') || '<div class="missing">Titluri indisponibile</div>';
}

export function buildHtmlSlides(story, { tiktok = false } = {}) {
  const split = coverage(story);
  const count = esc(sourceCount(story));
  const date = esc(storyDate(story));
  // One pair of cumulative boundaries for the photograph and both bars, including 0% segments.
  const stops = split ? `--a:${split.left}%;--b:${split.left + split.center}%` : '';
  const page = (kind, body) => `<!doctype html><html lang="ro"><head><meta charset="utf-8">
    <style>${css}</style></head><body class="${tiktok ? 'tiktok' : 'instagram'}" style="${stops}">
    <main class="${kind}">${body}</main></body></html>`;
  const mast = n => `<header class="mast"><b>thesite.ro</b>${date ? `<span>${date}</span>` : ''}0${n} / 03</header>`;
  return {
    slide1: page('cover', `${photo(story, split)}${mast(1)}
      <div class="lead"><h1>${esc(coverTitle(story.title || ''))}</h1></div>
      <footer><span>${count}</span><span>Compară titlurile <i></i></span></footer>
      ${figures(split)}`),
    slide2: page('comparison', `${mast(2)}<h1>Cum a titrat<br><em>presa?</em></h1>
      <section>${headlines(story)}</section>
      <footer>Fragmente din titluri <i></i></footer>`),
    slide3: page('breakdown', `${mast(3)}<h1>Cine a scris<br><em>despre asta?</em></h1>
      <div class="context">${count ? count + ' &nbsp;/&nbsp; ' : ''}Orientare editorială</div>
      ${figures(split)}
      <footer><span>Toate titlurile pe<br><b>thesite.ro</b></span><span>Link în bio <i></i></span></footer>`),
  };
}

// Runs in Chromium after images and local fonts have settled. Measure real glyphs, including
// the italic ending. Preserve word boundaries and signal omissions instead of clipping text.
export async function fitBoldPress() {
  await document.fonts.load('italic 900 60px source-serif-4', 'România șț');
  await document.fonts.ready;
  const main = document.querySelector('main');
  const unit = main.clientWidth / 100;
  for (const el of document.querySelectorAll('.lead h1, .quote p')) {
    const cover = el.matches('h1');
    // Keep a number with its unit, including when a long title is shortened.
    const words = el.textContent.trim().replace(/(\d)\s+(?=\p{Ll})/gu, '$1\u00a0').split(/ +/u);
    const box = el.parentElement;
    const min = Math.ceil(unit * (cover ? 6.1 : 4.65));
    const max = Math.round(unit * (cover ? 11.25 : 6.35));
    const fits = () => el.scrollWidth <= box.clientWidth && el.offsetHeight <= box.clientHeight;
    function write(length) {
      const excerpt = words.slice(0, length).join(' ');
      const suffix = length < words.length ? '…' : '';
      if (cover && length > 1) {
        let cut = Math.min(length - 1, Math.round(length * 0.6));
        // Keep the preposition with the emphasized phrase.
        if (cut > 1 && /^(în|din|cu|la|pe|de|pentru|[0-9]+)$/iu.test(words[cut - 1])) cut--;
        const ending = document.createElement('em');
        ending.textContent = words.slice(cut, length).join(' ') + suffix;
        el.replaceChildren(words.slice(0, cut).join(' ') + ' ', ending);
      } else {
        el.textContent = cover ? excerpt + suffix : '„' + excerpt + suffix + '”';
      }
    }
    write(words.length);
    el.style.fontSize = min + 'px';
    if (!fits()) {
      let low = 0, high = words.length;
      while (low + 1 < high) {
        const mid = Math.floor((low + high) / 2);
        write(mid);
        if (fits()) low = mid;
        else high = mid;
      }
      write(Math.max(low, 1));
    }
    let low = min, high = max;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      el.style.fontSize = mid + 'px';
      if (fits()) low = mid;
      else high = mid - 1;
    }
    el.style.fontSize = low + 'px';
    if (!fits()) throw new Error('Bold Press text exceeds the available space');
  }
}

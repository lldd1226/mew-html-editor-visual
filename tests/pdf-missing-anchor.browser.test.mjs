import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { launchBrowser } from './support/browser.mjs';
import { engineSource, highlightSource } from './support/pdf-harness.mjs';

test('PDF missing text shows one left caret while its full OCR range remains clickable', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<div class="page" data-page-number="1" style="position:relative;width:600px;height:200px;font:20px monospace"><span>word OCR</span><br><span style="margin-left:60px">noise tail</span></div>');
    await page.addStyleTag({ content: await readFile(new URL('../public/pdfdiff/replacement-review.css', import.meta.url), 'utf8') });
    await page.addScriptTag({ content: engineSource + '\n' + highlightSource });
    const result = await page.evaluate(() => {
      const div = document.querySelector('.page'), nodes = [...div.querySelectorAll('span')].map(span => span.firstChild);
      const locator = new PdfReviewProvider.PdfLocator({}, { document, getSourcePages: () => [1] });
      const { PdfConnections, diffIndex } = PdfSelectionDiff;
      const source = new PdfConnections(locator, 'word missing phrase tail');
      const raw = 'word OCR\nnoise tail', end = raw.indexOf(' tail');
      const parts = [{ start: 0, end: 8, node: nodes[0] }, { start: 9, end: raw.length, node: nodes[1] }];
      const full = new PdfConnections(locator, { raw, parts, sourcePages: [1], pages: [
        { number: 1, start: 0, end: raw.length, parts }
      ] });
      const layer = new PdfConnections(locator, { raw, parts, layer: div });
      const pairs = [diffIndex.between(source, 0, 4, full, 0, 4),
        diffIndex.between(source, 20, 24, full, end + 1, raw.length)];
      source.connections.set(full, { prepared: true, preparedRanges: pairs });
      const items = source.candidates([full], pairs);
      source.getDifferences = () => ({ items });
      source.prepared = { full, differences: { items } };
      const pdf = {};
      locator.documents.set(pdf, new Map([['pages:1', full]]));
      const [location] = locator.findLocations(pdf, [source.entry(13, 19)], true, [{ number: 1, index: layer }]);
      const target = location.targets[0];
      const { hits, focusHit } = layer.locateLayer([], [target]);
      const tool = ReviewHighlights.create({ document, classes: {
        selection: 'mew-pdf-selection-highlight', pointer: 'mew-pdf-review-pointer', missing: 'mew-pdf-missing-caret'
      } });
      const { boxes, notices: [notice] } = tool.measureHighlights(div, layer, hits, focusHit);
      const selected = tool.measureHighlights(div, layer, hits, focusHit, false);
      const { node } = tool.paintHighlight(div, boxes, 'orange', true);
      node.classList.add('mew-pdf-default-highlight');
      const marker = node.firstChild, pageBox = div.getBoundingClientRect();
      const range = document.createRange();
      range.setStart(nodes[0], 5); range.collapse(true);
      const pdfSelection = source.locateSource([{ index: layer, start: 9, end }]);
      return { range: target.range, html: notice.html, hit: pdfSelection.hit, clickBoxes: notice.clickBoxes, anchor: notice.box,
        selectionBoxes: selected.boxes,
        width: marker.getBoundingClientRect().width, markers: node.childElementCount,
        left: pageBox.left + (boxes[0].x + boxes[0].w / 2) * pageBox.width, expected: range.getBoundingClientRect().left,
        background: getComputedStyle(marker).backgroundColor, underline: getComputedStyle(marker).boxShadow };
    });
    assert.deepEqual(result.range, { start: 5, end: 14 });
    assert.deepEqual(result.hit, { start: 4, end: 20 });
    assert.equal(result.html, ' missing phrase ');
    assert.equal(result.markers, 1);
    assert.equal(result.width, 4);
    assert.ok(Math.abs(result.left - result.expected) < .1);
    assert.equal(result.background, 'rgba(0, 105, 204, 0.15)');
    assert.match(result.underline, /inset/);
    assert.equal(result.clickBoxes.length, 2);
    assert.deepEqual(result.selectionBoxes, result.clickBoxes);
    assert.ok(result.clickBoxes[1].w > result.width / 600);
    assert.ok(result.anchor.h > result.clickBoxes[0].h);
  } finally { await browser.close(); }
});

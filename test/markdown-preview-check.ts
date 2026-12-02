// Offline check of src/markdownPreviewSelection.ts: page recognition, the source file it reads
// from the page, the selection messages it takes, and the range of the Markdown file it gives
// Claude Code for a selection in the rendered page. 'vscode' is served from test/vscode-stub.ts.
//
//   node test/markdown-preview-check.ts

import { strict as assert } from 'node:assert';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, finish } from './harness.ts';

const stub = pathToFileURL(join(import.meta.dirname, 'vscode-stub.ts')).href;
registerHooks({
	resolve(specifier, context, next) {
		return specifier === 'vscode' ? { url: stub, shortCircuit: true } : next(specifier, context);
	},
});

const { markdownPreviewPage, pageScript, pageSource, parseSelection, sourceRange } = await import('../src/markdownPreviewSelection.ts');
type PageSelection = NonNullable<ReturnType<typeof parseSelection>>;

// As the Markdown extension renders its preview page: the settings HTML-escaped, a nonce on each script.
const source = 'file:///c%3A/w/it%27s%20%26%20notes.md';
const page = `<!DOCTYPE html>
			<html style="">
			<head>
				<meta http-equiv="Content-type" content="text/html;charset=UTF-8">
				<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-abc123';">
				<meta id="vscode-markdown-preview-data"
					data-settings="${JSON.stringify({ source, line: 0 }).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('\'', '&#39;')}"
					data-strings="{}"
					data-state="{}"
					data-initial-md-content="">
				<script src="https://file+.vscode-resource.vscode-cdn.net/pre.js" nonce="abc123"></script>
			</head>
			<body class="vscode-body"></body>
			</html>`;

await check('recognises the Markdown preview page and reads its source file', () => {
	assert.ok(markdownPreviewPage.matches(page));
	assert.ok(!markdownPreviewPage.matches('<html><head><title>SemanticDiff</title></head></html>'));
	assert.equal(pageSource(page), source);
});

await check('inserts the script with the page\'s nonce', () => {
	const webview = { onDidReceiveMessage: () => ({ dispose() {} }) } as never;
	const patched = markdownPreviewPage.patch(webview, page);
	assert.ok(patched.includes(`<head><script nonce="abc123">${pageScript}</script>`));
	assert.equal(markdownPreviewPage.patch(webview, patched), patched, 'a page set again keeps one copy of the script');
	markdownPreviewPage.clear();
});

const edge = (line: number, next: number | null, text: string, offset: number) => ({ line, next, text, offset });

await check('parses selection messages and rejects malformed ones', () => {
	const type = 'vscodeBridge.markdownPreviewSelection';
	const valid = { start: edge(2, 4, 'First paragraph.', 6), end: edge(2, 4, 'First paragraph.', 15), text: 'paragraph' };
	assert.deepEqual(parseSelection({ type, selection: valid }), valid);
	assert.equal(parseSelection({ type, selection: null }), null);
	assert.equal(parseSelection({ type: 'didClick', line: 3 }), undefined);
	assert.equal(parseSelection({ type, selection: { ...valid, end: edge(2, 4, 'First paragraph.', 99) } }), undefined, 'offset past the text');
	assert.equal(parseSelection({ type, selection: { ...valid, start: edge(5, 6, 'x', 0) } }), undefined, 'start after end');
	assert.equal(parseSelection({ type, selection: { ...valid, start: edge(2, 2, 'x', 0) } }), undefined, 'next block not after its own');
});

const lines = [
	'# Notes',
	'',
	'First paragraph.',
	'',
	'Second paragraph with **bold** and a [link](https://example.com/paragraph).',
	'',
	'- one',
	'- two',
	'',
	'```ts',
	'const x = 1;',
	'```',
];
// The blocks as the preview renders them: each with its source line, the next block's line and its text.
const heading = (offset: number) => edge(0, 2, 'Notes', offset);
const first = (offset: number) => edge(2, 4, 'First paragraph.', offset);
const second = (offset: number) => edge(4, 6, 'Second paragraph with bold and a link.', offset);
const one = (offset: number) => edge(6, 7, 'one', offset);
const code = (offset: number) => edge(9, 12, 'const x = 1;\n', offset);
const end = edge(12, null, '', 0); // The empty block after the last line.

const range = (s: PageSelection) => {
	const r = sourceRange(lines, s);
	return `${r.start.line}:${r.start.character}-${r.end.line}:${r.end.character}${r.exact ? '' : ' wide'}`;
};

await check('a word in plain text maps to its columns', () => {
	assert.equal(range({ start: first(6), end: first(15), text: 'paragraph' }), '2:6-2:15');
});

await check('a word inside markup maps to the word, not the markup', () => {
	assert.equal(range({ start: second(22), end: second(26), text: 'bold' }), '4:24-4:28');
});

await check('text that also appears in a link target widens to the start of its line', () => {
	// "paragraph" occurs once on the page and twice in the source, so its start is not trusted; the end is.
	assert.equal(range({ start: second(7), end: second(16), text: 'paragraph' }), '4:0-4:16 wide');
});

await check('a selection over several blocks maps from the first to the last', () => {
	assert.equal(range({ start: first(0), end: one(3), text: 'First paragraph.\nSecond paragraph with bold and a link.\none' }), '2:0-6:5');
});

await check('a whole block takes the markup on its line', () => {
	assert.equal(range({ start: heading(0), end: heading(5), text: 'Notes' }), '0:0-0:7');
	assert.equal(range({ start: second(0), end: second(38), text: 'Second paragraph with bold and a link.' }), `4:0-4:${lines[4]!.length}`);
});

await check('text in a code block maps to its columns', () => {
	assert.equal(range({ start: code(6), end: code(11), text: 'x = 1' }), '10:6-10:11');
	assert.equal(range({ start: code(0), end: code(13), text: 'const x = 1;\n' }), '9:0-11:3', 'the whole block takes its fences');
});

await check('a cursor maps to one point', () => {
	assert.equal(range({ start: first(3), end: first(3), text: '' }), '2:3-2:3');
});

await check('Select All maps to the whole file', () => {
	assert.equal(range({ start: heading(0), end, text: 'Notes\nFirst paragraph.' }), '0:0-11:3');
});

await check('a selection that ends at the start of the next block ends at that block\'s line', () => {
	assert.equal(range({ start: first(0), end: second(0), text: 'First paragraph.' }), '2:0-4:0');
});

finish();

// Reads the selection in VS Code's Markdown preview (markdown.preview, and the
// vscode.markdown.preview.editor custom editor), as a page handler of webviewSelection.ts. The
// preview is a webview with no selection API. The Markdown extension marks each rendered block
// with the 0-based source line it starts on (`data-line`), so the inserted script reports each
// edge of the selection as its block's line, the block's text and the offset in that text. The
// extension side finds the edge's text in the block's source lines and gives Claude Code the
// selection in the Markdown file. Where the source holds markup inside the selected words, the
// selection widens to whole lines and Claude Code gets the text the preview shows.

import * as vscode from 'vscode';
import { deliver, delivered, panelOf, reporter, type Delivered, type Delivery, type PageHandler } from './webviewSelection.ts';

const messageType = 'vscodeBridge.markdownPreviewSelection';

/** One edge of the selection, in the rendered block that holds it. */
export interface PageEdge {
	/** The 0-based source line the block starts on. */
	line: number;
	/** The lowest block line after `line`, or null for the last block. */
	next: number | null;
	/** The block's rendered text. */
	text: string;
	/** The edge's offset in `text`. */
	offset: number;
}

export interface PageSelection {
	start: PageEdge;
	end: PageEdge;
	/** The text the preview shows as selected; empty for a cursor. */
	text: string;
}

interface Preview {
	webview: vscode.Webview;
	/** The Markdown file the preview shows; a dynamic preview follows the active editor. */
	source: vscode.Uri | undefined;
	selection: PageSelection | undefined;
	owner: vscode.WebviewPanel | undefined;
	ownerEvents: vscode.Disposable | undefined;
	wasActive: boolean;
}

export interface MarkdownPreviewState {
	uri: vscode.Uri;
	active: boolean;
	/** Absent when the page has no selection. Lines are 1-based; an empty `text` means a cursor. */
	selection?: { startLine: number; endLine: number; text: string };
	delivered: Delivered;
}

/**
 * The script inserted into the preview page, before the preview's own script runs. It catches
 * the VS Code API object the preview gets, to post with. It posts once a selection settles: not
 * while a mouse button is down, and 150 ms after the last change.
 */
export const pageScript = `(() => {
	const acquire = globalThis.acquireVsCodeApi;
	if (typeof acquire !== 'function') { return; }
	let api;
	globalThis.acquireVsCodeApi = function () {
		api = acquire.apply(this, arguments);
		return api;
	};
	const post = selection => {
		try { api && api.postMessage({ type: '${messageType}', selection }); } catch { /* the preview must keep working */ }
	};
	const lineOf = el => {
		const line = el.nodeType === 1 && el.hasAttribute('data-line') ? Number(el.getAttribute('data-line')) : NaN;
		return Number.isInteger(line) && line >= 0 ? line : undefined;
	};
	const blocks = () => [...document.querySelectorAll('[data-line]')].filter(el => lineOf(el) !== undefined);
	const enclosing = node => {
		for (let n = node; n; n = n.parentNode) { if (lineOf(n) !== undefined) { return n; } }
		return undefined;
	};
	const edge = (block, container, offset) => {
		const line = lineOf(block);
		const range = document.createRange();
		range.selectNodeContents(block);
		if (container) { range.setEnd(container, offset); }
		let next = null;
		for (const el of blocks()) { const l = lineOf(el); if (l > line && (next === null || l < next)) { next = l; } }
		const text = block.textContent || '';
		return { line, next, text, offset: container ? range.toString().length : text.length };
	};
	const read = () => {
		const selection = document.getSelection();
		if (!selection || !selection.rangeCount) { return null; }
		const range = selection.getRangeAt(0);
		let start = enclosing(range.startContainer), end = enclosing(range.endContainer);
		// A selection that starts or ends between blocks, as after Select All, takes the first and the last block it touches.
		const touched = start && end ? [] : blocks().filter(el => range.intersectsNode(el));
		const first = start ? edge(start, range.startContainer, range.startOffset) : touched.length ? edge(touched[0], touched[0], 0) : null;
		const last = end ? edge(end, range.endContainer, range.endOffset) : touched.length ? edge(touched[touched.length - 1]) : null;
		return first && last ? { start: first, end: last, text: range.toString() } : null;
	};
	let down = false, timer;
	const settle = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (down) { return; }
			try { post(read()); } catch { post(null); }
		}, 150);
	};
	document.addEventListener('selectionchange', settle);
	document.addEventListener('mousedown', () => { down = true; }, true);
	document.addEventListener('mouseup', () => { down = false; settle(); }, true);
})();`;

const previews = new Map<vscode.Webview, Preview>();
const reportOnce = reporter('Markdown preview selection');

const isPreviewPage = (html: string): boolean => html.includes('id="vscode-markdown-preview-data"');

/** The Markdown file named in the page's settings, which the Markdown extension writes HTML-escaped into `data-settings`. */
export function pageSource(html: string): string | undefined {
	const escaped = /id="vscode-markdown-preview-data"[^>]*?\sdata-settings="([^"]*)"/.exec(html)?.[1];
	if (escaped === undefined) {
		return undefined;
	}
	const settings = JSON.parse(escaped.replaceAll('&quot;', '"').replaceAll('&#39;', '\'').replaceAll('&amp;', '&')) as { source?: unknown };
	return typeof settings.source === 'string' ? settings.source : undefined;
}

const isEdge = (e: unknown): e is PageEdge => {
	const { line, next, text, offset } = (e ?? {}) as Partial<PageEdge>;
	return Number.isInteger(line) && line! >= 0 && (next === null || (Number.isInteger(next) && next! > line!))
		&& typeof text === 'string' && Number.isInteger(offset) && offset! >= 0 && offset! <= text.length;
};

/** The page's selection; null when it has none, undefined when the message is not a valid one. */
export function parseSelection(message: unknown): PageSelection | null | undefined {
	if (!message || typeof message !== 'object' || (message as { type?: unknown }).type !== messageType) {
		return undefined;
	}
	const selection = (message as { selection?: Partial<PageSelection> | null }).selection;
	if (selection === null || selection === undefined) {
		return null;
	}
	const { start, end, text } = selection;
	return isEdge(start) && isEdge(end) && typeof text === 'string' && start.line <= end.line ? { start, end, text } : undefined;
}

interface Point { line: number; character: number }

/** Every index where `needle` starts in `haystack`, overlapping ones included. */
function occurrences(haystack: string, needle: string): number[] {
	const out: number[] = [];
	for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + 1)) {
		out.push(i);
	}
	return out;
}

/** The block's source lines: from its line to the line before the next block, without the blank lines at the end. */
function blockLines(lines: readonly string[], edge: PageEdge): { first: number; last: number } {
	const first = Math.min(edge.line, lines.length - 1);
	let last = Math.max(first, Math.min((edge.next ?? lines.length) - 1, lines.length - 1));
	while (last > first && !lines[last]!.trim()) {
		last--;
	}
	return { first, last };
}

/**
 * Where the edge is in the source, or undefined when its text is not found there. An edge at the
 * start or the end of its block's text is at the start or the end of the block's lines. Else the
 * text next to the edge, up to the end of its rendered line and then one word, is looked up in the
 * block's source. It must occur as often there as in the rendered block, and the edge takes the
 * occurrence of the same rank.
 */
function locate(lines: readonly string[], edge: PageEdge, side: 'start' | 'end'): Point | undefined {
	if (edge.line >= lines.length) {
		return { line: lines.length - 1, character: lines.at(-1)!.length }; // The empty block the preview adds after the last line.
	}
	const { first, last } = blockLines(lines, edge);
	const source = lines.slice(first, last + 1).join('\n');
	const point = (index: number): Point => {
		const before = source.slice(0, index);
		const line = first + (before.match(/\n/g)?.length ?? 0);
		return { line, character: index - (before.lastIndexOf('\n') + 1) };
	};
	const rendered = edge.text;
	if (side === 'start') {
		let from = edge.offset;
		while (from < rendered.length && /\s/.test(rendered[from]!)) {
			from++;
		}
		if (from === rendered.length) {
			return { line: last, character: lines[last]!.length };
		}
		if (!rendered.slice(0, from).trim()) {
			return { line: first, character: 0 }; // From the start of the block, with the markup before its text, such as `# ` or `- `.
		}
		const run = rendered.slice(from, (rendered.indexOf('\n', from) + 1 || rendered.length + 1) - 1).trimEnd();
		for (const anchor of new Set([run, run.split(/\s/)[0]!])) {
			const inPage = occurrences(rendered, anchor);
			const inSource = occurrences(source, anchor);
			const rank = inPage.indexOf(from);
			if (anchor && rank >= 0 && inPage.length === inSource.length) {
				return point(inSource[rank]!);
			}
		}
		return undefined;
	}
	let to = edge.offset;
	while (to > 0 && /\s/.test(rendered[to - 1]!)) {
		to--;
	}
	if (to === 0) {
		return { line: first, character: 0 };
	}
	if (!rendered.slice(to).trim()) {
		return { line: last, character: lines[last]!.length }; // To the end of the block, with the markup after its text, such as a closing `**`.
	}
	const run = rendered.slice(rendered.lastIndexOf('\n', to - 1) + 1, to).trimStart();
	for (const anchor of new Set([run, run.split(/\s/).at(-1)!])) {
		const inPage = occurrences(rendered, anchor);
		const inSource = occurrences(source, anchor);
		const rank = inPage.indexOf(to - anchor.length);
		if (anchor && rank >= 0 && inPage.length === inSource.length) {
			return point(inSource[rank]! + anchor.length);
		}
	}
	return undefined;
}

const before = (a: Point, b: Point): boolean => a.line < b.line || (a.line === b.line && a.character < b.character);

/**
 * The selection as a range of the Markdown file's lines. `exact` is false when an edge widened
 * to the start or end of its block's lines, because its text was not found in the source.
 */
export function sourceRange(lines: readonly string[], s: PageSelection): { start: Point; end: Point; exact: boolean } {
	const start = locate(lines, s.start, 'start');
	if (!s.text) {
		const at = start ?? { line: blockLines(lines, s.start).first, character: 0 };
		return { start: at, end: at, exact: !!start };
	}
	const end = locate(lines, s.end, 'end');
	const wideStart = { line: blockLines(lines, s.start).first, character: 0 };
	const lastLine = blockLines(lines, s.end).last;
	const wideEnd = { line: lastLine, character: lines[lastLine]!.length };
	const from = start ?? wideStart;
	const to = end ?? wideEnd;
	return before(to, from) ? { start: wideStart, end: wideEnd, exact: false } : { start: from, end: to, exact: !!start && !!end };
}

const docLines = (doc: vscode.TextDocument): string[] => Array.from({ length: doc.lineCount }, (_, i) => doc.lineAt(i).text);

export function toDelivery(doc: vscode.TextDocument, s: PageSelection): Delivery {
	const { start, end, exact } = sourceRange(docLines(doc), s);
	const selection = new vscode.Selection(start.line, start.character, end.line, end.character);
	return { doc, selection, ...exact ? {} : { text: s.text } };
}

const selectionKey = (s: PageSelection | undefined): string =>
	s ? `${s.start.line}:${s.start.offset}-${s.end.line}:${s.end.offset}:${s.text.length}` : 'none';

function forget(preview: Preview): void {
	preview.ownerEvents?.dispose();
	previews.delete(preview.webview);
}

/** Gives Claude Code the selection, or the file when the page has none, as for a text editor's cursor. */
function deliverPreview(preview: Preview): Promise<void> {
	const { selection, source } = preview;
	if (!source) {
		return Promise.resolve();
	}
	const isCurrent = () => preview.selection === selection && preview.source === source;
	return deliver(preview, selectionKey(selection), async () => {
		const doc = await vscode.workspace.openTextDocument(source);
		if (!isCurrent()) {
			return undefined;
		}
		return selection ? toDelivery(doc, selection) : { doc, selection: new vscode.Selection(0, 0, 0, 0) };
	}, isCurrent);
}

/** Takes the webview's panel once it is known, and follows its view state and disposal. */
function bind(preview: Preview): vscode.WebviewPanel | undefined {
	const owner = preview.owner ?? panelOf(preview.webview);
	if (owner && !preview.owner) {
		preview.owner = owner;
		try {
			preview.wasActive = owner.active;
			preview.ownerEvents = vscode.Disposable.from(
				// Claude Code may have cleared its chip while another editor was active, so a preview that becomes active sends its selection again.
				owner.onDidChangeViewState(() => {
					const active = owner.active;
					if (!owner.visible && !owner.options.retainContextWhenHidden) {
						preview.selection = undefined; // VS Code drops a hidden page, and it comes back with no selection.
					} else if (active && !preview.wasActive) {
						void deliverPreview(preview);
					}
					preview.wasActive = active;
				}),
				owner.onDidDispose(() => forget(preview)),
			);
		} catch {
			forget(preview); // A disposed panel throws on every property.
			return undefined;
		}
	}
	return owner;
}

/** Whether the preview's panel is the active editor. A page selection also changes when the preview renders an edit, and that must not take the chip from the text editor. */
function isActive(preview: Preview): boolean {
	try {
		return bind(preview)?.active ?? false;
	} catch {
		forget(preview);
		return false;
	}
}

function patchPage(webview: vscode.Webview, html: string): string {
	const nonce = /<script\b[^>]*\snonce="([^"]+)"/.exec(html)?.[1];
	if (!nonce || !html.includes('<head>')) {
		reportOnce('page', 'the Markdown preview page has no script nonce or no <head>; its selection is not read.');
		return html;
	}
	const previous = previews.get(webview);
	let source: vscode.Uri | undefined;
	try {
		const named = pageSource(html);
		source = named === undefined ? undefined : vscode.Uri.parse(named);
	} catch {
		// Left undefined; reported below.
	}
	if (!source) {
		reportOnce('source', 'the Markdown preview page names no source file in its settings; its selection is not read.');
	}
	const preview: Preview = previous ?? { webview, source, selection: undefined, owner: undefined, ownerEvents: undefined, wasActive: false };
	preview.source = source;
	preview.selection = undefined;
	previews.set(webview, preview);
	bind(preview);
	return html.includes(pageScript) ? html : html.replace('<head>', () => `<head><script nonce="${nonce}">${pageScript}</script>`);
}

export const markdownPreviewPage: PageHandler = {
	reportsSelection: true,
	matches: isPreviewPage,
	patch: patchPage,
	posted(webview, message) {
		const preview = previews.get(webview);
		const m = message as { type?: unknown; source?: unknown } | null;
		// A dynamic preview switches files with this message, not with a new page.
		if (preview && m?.type === 'updateContent' && typeof m.source === 'string' && m.source !== preview.source?.toString()) {
			preview.source = vscode.Uri.parse(m.source);
			preview.selection = undefined;
		}
	},
	seen(webview) {
		const preview = previews.get(webview);
		if (preview) {
			bind(preview);
		}
	},
	receive(webview, message) {
		const selection = parseSelection(message);
		if (selection === undefined) {
			return false;
		}
		const preview = previews.get(webview);
		if (preview) {
			const changed = selectionKey(selection ?? undefined) !== selectionKey(preview.selection);
			preview.selection = selection ?? undefined;
			if (changed && isActive(preview)) {
				void deliverPreview(preview);
			}
		}
		return true;
	},
	clear() {
		for (const preview of [...previews.values()]) {
			forget(preview);
		}
	},
};

/** The Markdown preview in front of each editor group, with its selection. */
export async function markdownPreviewSelections(): Promise<MarkdownPreviewState[]> {
	const shown: { preview: Preview; source: vscode.Uri; active: boolean; column: number }[] = [];
	for (const preview of previews.values()) {
		try {
			const owner = bind(preview);
			if (owner?.visible && preview.source) {
				shown.push({ preview, source: preview.source, active: owner.active, column: owner.viewColumn ?? 0 });
			}
		} catch {
			forget(preview); // A disposed panel throws on every property.
		}
	}
	const out: MarkdownPreviewState[] = [];
	for (const { preview, source, active } of shown.sort((a, b) => a.column - b.column)) {
		const state: MarkdownPreviewState = { uri: source, active, delivered: { chip: false, cli: false } };
		const s = preview.selection;
		if (s) {
			try {
				const { doc, selection, text } = toDelivery(await vscode.workspace.openTextDocument(source), s);
				const { start, end } = selection;
				state.selection = {
					startLine: start.line + 1,
					// A selection that ends at the start of a line does not include that line.
					endLine: (end.line > start.line && end.character === 0 ? end.line - 1 : end.line) + 1,
					text: s.text ? text ?? doc.getText(selection) : '',
				};
				state.delivered = delivered(preview, selectionKey(s));
			} catch (err) {
				reportOnce('read', `reading ${source.toString()} failed: ${err instanceof Error ? err.message : String(err)}`);
			}
		}
		out.push(state);
	}
	return out;
}

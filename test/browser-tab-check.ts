// Offline check of openTabAsUser in src/browserPages.ts: the tab opens in the background, and a
// VS Code without the proposed "browser" API gives an error that says what the user does about it.
// The end-to-end test runs with the API on, so it can't show those errors. 'vscode' is served from
// test/vscode-stub.ts.
//
//   node test/browser-tab-check.ts

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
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

const { window } = await import('vscode') as unknown as { window: Record<string, unknown> };
const { openTabAsUser } = await import('../src/browserPages.ts');

await check('the manifest asks for the "browser" API proposal', () => {
	const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { enabledApiProposals: string[] };
	assert.ok(manifest.enabledApiProposals.includes('browser'));
});

await check('the tab opens in the background without taking focus', async () => {
	const calls: unknown[][] = [];
	window['openBrowserTab'] = async (...args: unknown[]) => { calls.push(args); };
	await openTabAsUser('https://example.com/');
	assert.deepEqual(calls, [['https://example.com/', { background: true, preserveFocus: true }]]);
});

await check('without the argv.json line, the error names it and the restart', async () => {
	// VS Code 1.151.1's message, shortened.
	window['openBrowserTab'] = () => { throw new Error("Extension 'klaster1.vscode-bridge-for-claude-code' CANNOT use API proposal: browser.\nThe missing proposal MUST be added"); };
	await assert.rejects(openTabAsUser('https://example.com/'), /argv\.json[\s\S]*quit and start VS Code/);
});

await check('in a VS Code without the API, the error says to update', async () => {
	delete window['openBrowserTab'];
	await assert.rejects(openTabAsUser('https://example.com/'), /update VS Code/);
});

await check('any other failure keeps its message', async () => {
	window['openBrowserTab'] = async () => { throw new Error('Failed to open browser tab'); };
	await assert.rejects(openTabAsUser('https://example.com/'), /^Error: Failed to open browser tab$/);
});

finish();

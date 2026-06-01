// Keeps the verbatim copy-paste helper block in README.md in sync with the real
// library source (packages/zod-schema-for/src/index.ts).
//
//   tsx scripts/sync-readme.ts            # writes README.md in place
//   tsx scripts/sync-readme.ts --check    # exits non-zero if out of sync (CI)
//
// The block lives between these markers in README.md:
//   <!-- BEGIN: src/index.ts -->
//   <!-- END: src/index.ts -->
// and is rendered as a ```ts fenced code block containing the exact source.
//
// Zero new deps: runs via `tsx`, uses only Node built-ins.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const SRC_PATH = join(ROOT, 'packages', 'zod-schema-for', 'src', 'index.ts');
const README_PATH = join(ROOT, 'README.md');

const BEGIN = '<!-- BEGIN: src/index.ts -->';
const END = '<!-- END: src/index.ts -->';

const check = process.argv.includes('--check');

function buildBlock(source: string): string {
	// Normalize trailing whitespace to a single trailing newline inside the fence.
	const body = source.replace(/\s+$/, '');
	return `${BEGIN}\n\n\`\`\`ts\n${body}\n\`\`\`\n\n${END}`;
}

function main() {
	const source = readFileSync(SRC_PATH, 'utf8');
	const readme = readFileSync(README_PATH, 'utf8');

	const beginIdx = readme.indexOf(BEGIN);
	const endIdx = readme.indexOf(END);

	if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
		console.error(
			`sync-readme: could not find markers in README.md.\n` +
				`Expected both "${BEGIN}" and "${END}" (in that order).`,
		);
		process.exit(1);
	}

	const before = readme.slice(0, beginIdx);
	const after = readme.slice(endIdx + END.length);
	const next = `${before}${buildBlock(source)}${after}`;

	if (check) {
		if (next !== readme) {
			console.error(
				`sync-readme: README.md is OUT OF SYNC with packages/zod-schema-for/src/index.ts.\n` +
					`Run "pnpm readme" to update it, then commit the result.`,
			);
			process.exit(1);
		}
		console.log('sync-readme: README.md is in sync. ✓');
		return;
	}

	if (next === readme) {
		console.log('sync-readme: README.md already up to date. ✓');
		return;
	}

	writeFileSync(README_PATH, next);
	console.log('sync-readme: README.md updated. ✓');
}

main();

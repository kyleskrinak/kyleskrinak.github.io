/**
 * Tells a script whether Node started it or another module imported it, so
 * the script's CLI code runs only when Node starts the script.
 *
 * Node resolves the main module's path through symlinks before it sets
 * import.meta.url, but process.argv[1] keeps the path the caller typed. A
 * plain compare of the two fails when the caller runs a script through a
 * symlinked path, and the script then exits 0 without doing anything. This
 * check resolves both paths first.
 */

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Returns true when the module at moduleUrl is the script Node started.
 * Pass the module's own import.meta.url.
 */
export function isEntryPoint(moduleUrl, argv1 = process.argv[1]) {
	if (!argv1) return false;
	let started;
	try {
		started = realpathSync(argv1);
	} catch (err) {
		if (err.code === 'ENOENT') return false;
		throw err;
	}
	return realpathSync(fileURLToPath(moduleUrl)) === started;
}

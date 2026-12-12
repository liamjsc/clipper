import { importSettled } from './importer.ts';
import { holdJobs, releaseJobs } from './jobs.ts';
import { library, openLibrary, setLibrary } from './library.ts';

/**
 * Switches the running server to the library at `root`, creating it if needed. The queue and any
 * scan finish with the old library before it closes. If `root` can't be opened, this throws and
 * the old library stays open.
 */
export async function switchLibrary(root: string): Promise<void> {
	if (root === library().root) return;
	await holdJobs();
	try {
		await importSettled();
		setLibrary(openLibrary(root));
	} finally {
		releaseJobs();
	}
}

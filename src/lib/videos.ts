import { count } from './library.ts';

/** What Delete asks before it deletes a video: its file name and the clips that go with it. */
export function deleteQuestion(fileName: string, clips: number): string {
	const what = clips ? `Delete ${fileName} and its ${count(clips, 'clip')}?` : `Delete ${fileName}? It has no clips.`;
	return `${what}\n\nThe video file goes to the Trash. Exported clips and rendered highlights stay.`;
}

/**
 * Asks, then deletes a video through `DELETE /api/videos/<id>`. Resolves to null if the user says
 * no, or else to the id of its session, null when the session went with it. Throws the server's
 * reason when nothing was deleted.
 */
export async function deleteVideo(video: { id: number; fileName: string }, clips: number): Promise<{ session: number | null } | null> {
	if (!confirm(deleteQuestion(video.fileName, clips))) return null;
	const res = await fetch(`/api/videos/${video.id}`, { method: 'DELETE' });
	if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
	return res.json();
}

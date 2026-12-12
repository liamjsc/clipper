export type ChapterInfo = {
	chapterGroup: string;
	chapterIndex: number;
	isGoPro: boolean;
};

const GOPRO_NAME = /^G[XH](\d{2})(\d{4})\.mp4$/i;
const VIDEO_NAME = /^[^.].*\.(mp4|mov)$/i;

export function isVideoFile(fileName: string): boolean {
	return VIDEO_NAME.test(fileName);
}

export function chapterInfo(fileName: string): ChapterInfo {
	const m = GOPRO_NAME.exec(fileName);
	if (m) return { chapterGroup: m[2], chapterIndex: Number(m[1]), isGoPro: true };
	return { chapterGroup: fileName.replace(/\.[^.]+$/, ''), chapterIndex: 1, isGoPro: false };
}

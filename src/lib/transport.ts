export const RATES = [1, 2, 4, 8] as const;

export type Transport =
	| { kind: 'paused' }
	| { kind: 'forward'; rate: number }
	| { kind: 'reverse'; rate: number };

export type TransportKey = 'j' | 'k' | 'l' | 'space';

const faster = (rate: number) => RATES.find((r) => r > rate) ?? RATES[RATES.length - 1];

/** J, K, L shuttle: repeating a direction doubles its speed up to 8x; K or Space stops. */
export function shuttle(t: Transport, key: TransportKey): Transport {
	switch (key) {
		case 'k':
			return { kind: 'paused' };
		case 'space':
			return t.kind === 'paused' ? { kind: 'forward', rate: 1 } : { kind: 'paused' };
		case 'l':
			return { kind: 'forward', rate: t.kind === 'forward' ? faster(t.rate) : 1 };
		case 'j':
			return { kind: 'reverse', rate: t.kind === 'reverse' ? faster(t.rate) : 1 };
	}
}

export function transportLabel(t: Transport): string {
	if (t.kind === 'paused') return 'paused';
	return `${t.kind === 'forward' ? '▶' : '◀'} ${t.rate}x`;
}

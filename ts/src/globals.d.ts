// Variabel dan fungsi yang sudah ada di index.html
declare const SUARA_PS: Record<string, string>;
declare const ac: AudioContext;
declare const mute: boolean;
declare var lastSnd: number;
declare function sEng(): void;
declare var snd: (f: number, d?: number, v?: number) => void;
declare var sClick: (kind?: string) => void;
interface Window { bunyiNotif?: () => void; }
interface GameRingkas { id: string | number; name: string; last?: number; }
interface HasilUkuran { bytes?: number | null; partial?: boolean; dir?: string; why?: string; }
declare const games: GameRingkas[];
declare const api: { gameSize(id: GameRingkas['id']): Promise<HasilUkuran> };

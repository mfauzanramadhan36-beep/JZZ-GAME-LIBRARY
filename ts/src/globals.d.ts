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
interface PesanAI { role: 'user' | 'assistant'; content: string; }
interface HasilAI { code: string; lang: string; raw: string; note?: string; cut?: boolean; error?: string; needKey?: boolean; }
interface KodeSimpan { id: string; title: string; lang: string; folder: string; code: string; at: number; upd: number; }
declare const api: {
  gameSize(id: GameRingkas['id']): Promise<HasilUkuran>;
  aiHasKey(): Promise<boolean>;
  statSql(): Promise<{ judul: string; kolom: string[]; baris: unknown[][] }[]>;
  aiSetKey(key: string): Promise<boolean>;
  aiCode(msgs: PesanAI[]): Promise<HasilAI>;
  aiSave(code: string, lang: string, buka: boolean): Promise<string | undefined>;
};
declare function toast(pesan: string): void;
declare function kdLoad(): KodeSimpan[];
declare function kdStore(list: KodeSimpan[]): boolean;
declare function kdRender(): void;
declare function voiceClose(): void;
interface Window { gpTest?: boolean; gpTestOpen?: () => void; }

// Dipakai commands.ts (dibuat di index.html)
interface Perintah { label: string; run: () => unknown; }
declare const VT: [string, string, string[]][];
declare const VC: [string[], string, () => unknown][];
declare const MED: HTMLElement[];
declare const M: { tracks: { id: string; name: string; artist?: string }[] };
declare function $(pilih: string): HTMLElement;
declare function view(tab: string): void;
declare function openMedia(url?: string, nama?: string): void;
declare function qPlay(ids: string[], mulai: number, asal: string): void;
declare function vFindGame(nama: string, minimal: number): number;
declare function vGame(indeks: number): void;
declare function vWeb(url: string, nama: string): void;
declare function gpTestOpen(): void;
declare var voiceParse: (raw: string, opt?: unknown) => Perintah | null;

// react-dom versi UMD juga menyediakan createRoot
declare const ReactDOM: { createRoot: typeof import('react-dom/client').createRoot };

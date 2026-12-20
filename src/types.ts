// Tipos compartilhados entre o background, o content script e as páginas.

/** Retângulo simples (em pixels CSS). */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** O que cada frame responde quando procuramos a área rolável. */
export interface Candidate {
  /** Quanto maior, mais provável que seja o conteúdo que a pessoa quer. */
  score: number;
  scrollHeight: number;
  clientHeight: number;
  /** URL do frame, só para log. */
  url: string;
}

/** Informações da área escolhida, já com a posição na aba inteira. */
export interface TargetInfo {
  /** Retângulo visível da área, em pixels CSS da página de cima (aba). */
  rectInTab: Rect;
  /** Altura visível da área, em pixels CSS do próprio frame. */
  clientHeight: number;
  scrollHeight: number;
  /** Posição de rolagem atual da área. */
  scrollTop: number;
}

export interface CaptureOptions {
  /** Esconde cabeçalhos fixos/grudados depois do primeiro print. */
  hideFixed: boolean;
  /** Tempo de espera entre um print e outro (ms). Mínimo ~550 (limite do Chrome). */
  delayMs: number;
}

/** Mensagens que o popup e o content script mandam para o background. */
export type BgMessage =
  | { type: 'start-auto'; tabId: number; options: CaptureOptions }
  | { type: 'start-pick'; tabId: number; options: CaptureOptions }
  | { type: 'picked'; token: string }
  | { type: 'pick-cancelled'; token: string };

/** API que o content script expõe em cada frame (mundo isolado da extensão). */
export interface ShotApi {
  setToken(token: string): void;
  findCandidate(): Candidate | null;
  startPicker(token: string): void;
  stopPicker(): void;
  prepare(token: string, useCandidate: boolean): Promise<TargetInfo | null>;
  /** Recalcula onde a área está na aba (a janela pode ter mudado de tamanho). */
  locate(): Promise<TargetInfo | null>;
  scrollTo(y: number): Promise<number>;
  hideFixed(): void;
  restore(): void;
}

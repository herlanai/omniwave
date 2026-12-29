export interface Episode {
  Title: string;
  Description?: string;
  URL: string;
  show?: string;
  Date?: string;
  Duration?: string;
  Image?: string;
  Link?: string;
  Caption?: string;
  YouTube?: boolean;
  YouTubeURL?: string;
  Video?: boolean;
  VideoURL?: string;
  AudioURL?: string;
}
export interface Feed {
  Title: string;
  Description?: string;
  URL: string;
  Image?: string;
  Episodes: Episode[];
  ETag?: string;
  LastModified?: string;
  checkedAt?: number;
  Stream?: Episode;
}
export interface Cue {
  t: number;
  end?: number;
  text: string;
  zh?: string;
}
export interface Note {
  t: number;
  quote: string;
  text: string;
}
export interface Detail {
  lines: Cue[];
  delay?: number;
  chat: [string, string][];
  guide: string;
  essay: string;
  notes?: Note[];
}
export interface CaptionStyle {
  original: string;
  translation: string;
  size: number;
  opacity: number;
  visible: boolean;
}
export type VoiceChoices = { mili?: string; light?: string; mlx?: string };
export interface Library {
  feeds: Feed[];
  welcomeDismissed?: boolean;
  recent: Episode[];
  liked: Record<string, Episode>;
  offline: Record<
    string,
    { id: string; videoID?: string; video?: boolean; episode: Episode }
  >;
  base: string;
  model: string;
  whisper: string;
  cloud?: string;
  engine?: string;
  translator: string;
  translatorChosen?: boolean;
  dub?: boolean;
  mix?: boolean;
  mlx?: boolean;
  mili?: boolean;
  voices?: VoiceChoices;
  lang?: number;
  autoZh?: boolean;
  rate?: number;
  captionStyle?: CaptionStyle;
}
export type Stats = {
  days: Record<string, number>;
  finished: Record<string, number>;
};
export type ModelInfo = { ready: boolean; engine: boolean };
export type SubtitleTask = {
  key: string;
  detail: Detail;
  generate: boolean;
  lines: Cue[];
  translated: number;
  controller: AbortController;
  stage: string;
  status: string;
  token?: string;
  translationError?: Error;
  queue?: { add: (start: number) => void; finish: () => Promise<void> };
};

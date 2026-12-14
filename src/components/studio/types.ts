export interface StudioProps {
  account: string;
  it: boolean;
  onGame: (id: number) => void;
  onPlay: (id: number) => void;
  demo: boolean;
}

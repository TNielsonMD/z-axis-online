import type { Theme } from "@/lib/theme";

export type ReaderTheme = "paper" | "sepia" | "dusk" | "night";
export type Settings = {
  theme: ReaderTheme;
  font: "serif" | "sans";
  size: number;
  leading: "compact" | "normal" | "loose";
  width: "narrow" | "medium" | "wide";
  layout: "pages" | "scroll";
  turn: boolean;
};

export const SIZES = [14, 15, 16, 17, 18, 19, 20, 22, 24, 26];
export const LEADING = { compact: 1.45, normal: 1.6, loose: 1.8 } as const;
/** Line length in ems of the body text: about 60, 70 and 80 characters. */
export const MEASURE = { narrow: 28, medium: 33, wide: 39 } as const;

export const THEMES: { id: ReaderTheme; label: string; bg: string; ink: string }[] = [
  { id: "paper", label: "Paper", bg: "#f7f4ee", ink: "#2a2724" },
  { id: "sepia", label: "Sepia", bg: "#f1e7d3", ink: "#3d3226" },
  { id: "dusk", label: "Dusk", bg: "#2b2d31", ink: "#dcd9d2" },
  { id: "night", label: "Night", bg: "#141518", ink: "#c4c7cc" },
];

const KEY = "abr-reader";

export function loadSettings(site: Theme): Settings {
  const phone = window.matchMedia("(max-width: 640px)").matches;
  const base: Settings = {
    theme: site === "dark" ? "night" : "paper",
    font: "serif",
    size: phone ? 17 : 18,
    leading: "normal",
    width: "medium",
    layout: "pages",
    turn: true,
  };
  try {
    return { ...base, ...(JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Settings>) };
  } catch {
    return base;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: settings last for this visit */
  }
}

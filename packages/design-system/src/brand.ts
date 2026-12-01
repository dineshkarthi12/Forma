/** FORMA brand constants shared by every surface. */
export const brand = {
  name: "FORMA",
  descriptor: "Professional Creative Studio",
  tagline: "Create Without Limits.",
  /** The F-mark as SVG path data in a 64×64 viewBox (two ribbons). */
  mark: {
    viewBox: "0 0 64 64",
    upper:
      "M9 57 L24.5 19.5 C28 11.5 33.5 7 42 7 L59 7 L54.6 17.6 C52.8 21.8 49.8 24 45.6 24 L37.4 24 C34.6 24 32.9 25.3 31.8 28 L20.6 55.2 C20.1 56.4 19.3 57 18 57 Z",
    lower: "M29.2 30.5 L54 30.5 L49.3 40.1 C48.2 42.3 46.4 43.5 44 43.5 L23.9 43.5 Z",
    gradientFrom: "#20BFA5",
    gradientTo: "#073F3B",
  },
} as const;

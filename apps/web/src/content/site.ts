import { Aperture, Clapperboard, Layers, Palette, Sparkles, Users, type LucideIcon } from "lucide-react";

export type ProductSlug = "photo" | "video" | "color" | "motion" | "ai" | "studio";

export interface Product {
  slug: ProductSlug;
  name: string;
  icon: LucideIcon;
  short: string;
  headline: string;
  description: string;
  /** Shipping capabilities — each one backed by tests (see docs/roadmap/capability-matrix.md). */
  available: string[];
  /** Honest roadmap. Never shown as available. */
  inDevelopment: string[];
  accent: string;
}

export const PRODUCTS: Product[] = [
  {
    slug: "photo", name: "FORMA Photo", icon: Aperture, short: "Retouch, grade and finish stills.",
    headline: "Non-destructive photo editing, accurate to the pixel.",
    description: "A linear-light image pipeline with white balance, exposure, tone, curves, HSL, detail and effects. Your originals are never modified — every edit is a recipe you can revisit on any device.",
    available: [
      "White balance, exposure with highlight shoulder, contrast, highlights, shadows, whites, blacks",
      "Monotone tone curves (RGB, R, G, B) and an 8-band HSL colour mixer",
      "Vibrance, saturation, sharpening, luminance and colour noise reduction, vignette",
      "Crop with aspect lock, straighten with auto-fit, rotate and flip",
      "Built-in presets, auto tone, before/after, unlimited undo",
      "Live histogram computed from the edited image",
      "Full-resolution JPEG / PNG / WebP export",
      "EXIF metadata, ratings, flags, tags and collections",
    ],
    inDevelopment: ["Layers, masks and blend modes", "Healing and clone tools", "Full RAW demosaicing (embedded RAW previews today)", "16-bit and print-profile export", "GPU (WebGL/WebGPU) rendering"],
    accent: "#20BFA5",
  },
  {
    slug: "video", name: "FORMA Video", icon: Clapperboard, short: "Cut, trim and finish on a real timeline.",
    headline: "A frame-accurate multitrack timeline.",
    description: "Edit with overwrite and insert, trim, ripple, roll, slip and slide, split, speed and reverse — then render in the cloud with the same engine that drives the preview.",
    available: [
      "Multitrack video and audio with linked A/V clips",
      "Trim, ripple trim, roll, slip, slide, split, snapping and markers",
      "Speed change, reverse, fades, cross-dissolves and titles",
      "Transform keyframes with eased interpolation",
      "Automatic 720p proxies, thumbnails and waveforms",
      "Cloud render to H.264 (720p–2160p), ProRes 422 and WAV, verified with ffprobe",
    ],
    inDevelopment: ["Multicam editing", "Nested sequences", "Captions and subtitles track", "Speed ramps", "In-browser (WebCodecs) export"],
    accent: "#087F75",
  },
  {
    slug: "color", name: "FORMA Color", icon: Palette, short: "Grade with real scopes and LUTs.",
    headline: "Colour science you can measure.",
    description: "Lift, gamma, gain and offset, hue curves and .cube LUTs, with scopes computed from actual pixels — never decorative.",
    available: [
      "Lift / gamma / gain / offset grading engine with pivoted contrast",
      ".cube LUT import (1D and 3D, trilinear) with strength control",
      "Histogram, waveform, RGB parade and vectorscope computed from image data",
      "Statistical shot matching",
    ],
    inDevelopment: ["Dedicated colour workspace with colour wheels", "Node-based grading", "ACES / wide-gamut colour management", "LUT application in video renders"],
    accent: "#20BFA5",
  },
  {
    slug: "motion", name: "FORMA Motion", icon: Layers, short: "Animate titles and layers.",
    headline: "Keyframes, easing and titles.",
    description: "Animate position, scale, rotation and opacity with bezier easing that renders exactly as it previews.",
    available: ["Keyframes for position, scale, rotation and opacity", "Linear, ease and custom bezier easing", "Titles with font, size, colour and placement"],
    inDevelopment: ["Graph editor", "Shape layers and masks", "Motion tracking", "Chroma key", "Rotoscoping"],
    accent: "#087F75",
  },
  {
    slug: "ai", name: "FORMA AI", icon: Sparkles, short: "Generative tools, honestly wired.",
    headline: "Provider-independent AI, with you in control.",
    description: "Background removal, object removal, generative fill and expand, upscaling, text-to-image and AI captions through pluggable providers. Every result is saved as a new version you can accept or reject.",
    available: [
      "Provider adapters for OpenAI (images, Whisper captions) and Stability AI (edit, upscale, generate)",
      "Job queue with progress, retry and accept/reject",
      "Monthly usage limits per plan",
      "Clearly labelled demo mode using classical (non-AI) processing when no provider is configured",
    ],
    inDevelopment: ["Text-to-video and image-to-video", "Frame interpolation", "Smart selection and subject masks"],
    accent: "#20BFA5",
  },
  {
    slug: "studio", name: "FORMA Studio", icon: Users, short: "Projects, media and teams.",
    headline: "One home for every project and every collaborator.",
    description: "Workspaces, role-based permissions, resumable uploads, versions with conflict detection, comments with timecodes, approvals and review links.",
    available: [
      "Eight team roles enforced on the server",
      "Resumable chunked uploads with file-signature verification",
      "Project versions with optimistic concurrency and three-way merge",
      "Time-coded comments, image annotations, approvals and review links",
      "Notifications and an activity audit log",
      "Folders, collections, tags, ratings and favourites",
    ],
    inDevelopment: ["Real-time presence (WebSockets)", "Email delivery for invitations", "Online payments"],
    accent: "#087F75",
  },
];

export const PLATFORMS = [
  { name: "Web", detail: "Edit, review and collaborate in the browser." },
  { name: "Desktop", detail: "Windows and macOS: local media, autosave, local renders." },
  { name: "Mobile", detail: "iOS and Android: capture, organise and upload on the go." },
];

export const SOLUTIONS = [
  { title: "Film & episodic", body: "Proxy-based editing, ProRes masters, versioned cuts and time-coded review for production companies." },
  { title: "Photography studios", body: "Ingest, rate and grade large shoots with non-destructive edits that follow you across devices." },
  { title: "Agencies & brands", body: "Roles, approvals and review links keep clients and creative teams on the same version." },
  { title: "Independent creators", body: "Professional tools on the web, desktop and phone with one account and one library." },
];

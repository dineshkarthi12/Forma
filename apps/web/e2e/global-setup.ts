import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const FIXTURES = join(__dirname, ".fixtures");

export default function globalSetup() {
  mkdirSync(FIXTURES, { recursive: true });
  const ff = (args: string[]) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
  if (!existsSync(join(FIXTURES, "ridge.jpg"))) ff(["-f", "lavfi", "-i", "testsrc2=s=1600x1000", "-frames:v", "1", "-q:v", "3", join(FIXTURES, "ridge.jpg")]);
  if (!existsSync(join(FIXTURES, "grey.jpg"))) ff(["-f", "lavfi", "-i", "color=c=0x777777:s=1200x800", "-frames:v", "1", "-q:v", "2", join(FIXTURES, "grey.jpg")]);
  if (!existsSync(join(FIXTURES, "blemish.png"))) ff(["-f", "lavfi", "-i", "color=c=0x777777:s=1200x800", "-vf", "drawbox=x=590:y=390:w=20:h=20:color=0x202020:t=fill", "-frames:v", "1", join(FIXTURES, "blemish.png")]);
  if (!existsSync(join(FIXTURES, "blue.png"))) ff(["-f", "lavfi", "-i", "color=c=0x1F4FE0:s=400x400", "-frames:v", "1", join(FIXTURES, "blue.png")]);
  if (!existsSync(join(FIXTURES, "solid.mp4")))
    ff(["-f", "lavfi", "-i", "color=c=0x2E6A8E:s=1280x720:r=25:d=6", "-f", "lavfi", "-i", "sine=frequency=330:duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", join(FIXTURES, "solid.mp4")]);
  if (!existsSync(join(FIXTURES, "clip.mp4")))
    ff(["-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25:d=4", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", join(FIXTURES, "clip.mp4")]);
}

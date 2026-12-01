// Re-encodes the raw AI clips into web-ready, scrub-friendly MP4s and extracts
// the still frames the site uses as posters / "held" frames.
//
//   node scripts/prepare-assets.mjs
//   FFMPEG=/path/to/ffmpeg FFPROBE=/path/to/ffprobe node scripts/prepare-assets.mjs
//
// Edit CLIPS below if you swap in new videos.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
const SRC = join(root, 'piublic');

const CLIPS = [
  // name,    source file,                                        upscale-sharpen
  { name: 'tower',   file: 'Camera_passing_through_tower_facade_07db64bd.mp4',  sharpen: false },
  { name: 'living',  file: 'Camera_gliding_through_luxury_ap\u2026_ee5d3aa0.mp4', sharpen: false },
  { name: 'bedroom', file: 'Apartment_floor_plan_bedroom.mp4',                  sharpen: false },
  { name: 'bath',    file: 'Apartment_floor_plan_bathroom_tour_441e8e0e.mp4',   sharpen: true  }, // 640x360 source
];

mkdirSync(join(root, 'assets/video'), { recursive: true });
mkdirSync(join(root, 'assets/img'), { recursive: true });

const run = (bin, args) => execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();

for (const c of CLIPS) {
  const input = join(SRC, c.file);
  const out = join(root, 'assets/video', `${c.name}.mp4`);
  const vf = c.sharpen
    ? 'scale=1280:720:flags=lanczos,unsharp=5:5:0.7:5:5:0.0,format=yuv420p'
    : 'scale=1280:720:flags=lanczos,format=yuv420p';
  // g=3 / no B-frames => every seek decodes at most 3 frames, so scrubbing & reverse play are smooth.
  run(FFMPEG, ['-v', 'error', '-y', '-i', input, '-an', '-vf', vf,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-g', '3', '-bf', '0',
    '-movflags', '+faststart', out]);

  const frames = parseInt(run(FFPROBE, ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out]).trim(), 10);
  const still = (n, name, q = 2) => run(FFMPEG, ['-v', 'error', '-y', '-i', out,
    '-vf', `select='eq(n,${n})'`, '-vsync', '0', '-frames:v', '1', '-q:v', String(q),
    '-update', '1', join(root, 'assets/img', name)]);
  still(0, `${c.name}-first.jpg`);
  still(frames - 1, `${c.name}-last.jpg`);
  console.log(`${c.name}: ${frames} frames`);
}

# Aurelle — interactive tower

Hover a floor → fly through the facade → explore the floor plan → step into any room.
Plain HTML / CSS / JS. No build step.

## Run it
```
node server.js        # http://localhost:3000
```
(Opening `index.html` directly also works, but use the server for the smoothest video scrubbing.)

## Deploy
Upload the folder to Vercel / Netlify / any static host. `.vercelignore` already excludes the raw
`piublic/` clips and tooling.

## The page below the tower
The idea, key numbers, homes, shared spaces, address, builders and a call-to-action follow the fly-through. All copy is placeholder:
the text lives in `index.html` (search for `PLACEHOLDER`), and the homes cards are driven by `residences` in `js/config.js`.
The amenity panels and image tiles use frames from your videos as stand-ins: swap the `<img>` files for real renders.
The map is an illustrative SVG — replace the `<figure class="loc__map">` with an embedded live map when you have an address.

## Make it yours — everything is in `js/config.js`
Brand name, headline, prices, which floors are available, unit specs, room copy, lead-form endpoint,
and the on-plan hotspot positions.

## Swap in new videos
1. Drop the raw clips in `piublic/` and edit the `CLIPS` list at the top of `scripts/prepare-assets.mjs`.
2. `node scripts/prepare-assets.mjs` (needs `ffmpeg` + `ffprobe` on PATH, or set `FFMPEG` / `FFPROBE`).
   It re-encodes with a short keyframe interval, which is what makes scrubbing and reverse play smooth.
3. If the tower or plan framing changes, re-tune `tower.*` and `plan.bbox` and the room `hotspot` values in `config.js`.

## Lead form
Set `lead.endpoint` in `config.js` (Formspree, Make, Zapier, your API). It POSTs JSON.
With no endpoint it falls back to opening an email to `lead.email`.

## Controls
Hover/click a floor · scroll or drag the timeline to fly · `1 2 3` rooms · `Esc` back · ↑/↓ then Enter to pick a floor.

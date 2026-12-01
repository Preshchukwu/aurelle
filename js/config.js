/* ------------------------------------------------------------------
   Everything you'd want to change without touching the engine lives here.
   Brand name, copy, prices, which levels are for sale, hotspot positions…
   NOTE: every name / number / price below is PLACEHOLDER copy.
------------------------------------------------------------------- */
window.SITE = {
  brand: {
    name: 'Aurelle',
    eyebrow: 'Reservations open · Levels 12–30',
    headline: ['Wake up', 'above the bay.'],
    blurb: 'Move across the tower to choose a level, then scroll to step inside.',
  },

  /* Lead form. Set endpoint to a Formspree / Make / Zapier / your API URL and the
     form will POST JSON to it. With no endpoint it falls back to opening an email. */
  lead: {
    endpoint: '',
    email: 'sales@example.com',
  },

  videos: {
    tower: 'assets/video/tower.mp4',     // tower  ->  floor plan   (first frame = hero, last frame = floor plan)
  },

  /* ---------- Tower hero (coordinates are fractions of the 16:9 video frame) ---------- */
  tower: {
    bandX: [0.364, 0.639],     // left / right edge of the tower in frame
    firstRowY: 20 / 720,       // vertical centre of the top row of windows
    rowStep: 32 / 720,         // distance between rows
    rows: 14,
    topFloor: 30,
    featuredFloor: 19,         // the level the camera flies to (the glowing window)
    availableFloors: [19, 20, 22, 23, 25, 27, 28, 30],
    basePriceM: 1.22,          // price (in $M) at the lowest visible level
    pricePerFloorM: 0.065,
    lowestFloor: 17,
    penthouseFloor: 30,
  },

  /* ---------- The home you fly into ---------- */
  unit: {
    name: 'The Cove',
    penthouseName: 'Sky Terrace',
    beds: '1 bed + study',
    baths: '2 baths',
    size: '115 m²',
    spec: '1 bed + study · 2 bath · 115 m²',
    blurb: 'A corner home with a wall of glass to the water, a kitchen made for hosting, and a main suite that opens onto its own balcony.',
  },

  /* ---------- Homes grid (the cards further down the page) ---------- */
  residences: [
    { name: 'The Cove',    beds: '1 bed + study', baths: '2 bath',   size: '115 m²', floors: 'Levels 17–30', from: '$1.35M', status: 'Available',  image: 'assets/img/tower-last.jpg' },
    { name: 'The Reach',   beds: '2 bed',         baths: '2 bath',   size: '156 m²', floors: 'Levels 12–30', from: '$1.82M', status: 'Limited',    image: 'assets/img/living-last.jpg' },
    { name: 'The Crest',   beds: '3 bed',         baths: '3.5 bath', size: '218 m²', floors: 'Levels 24–38', from: '$2.74M', status: 'Limited',    image: 'assets/img/bedroom-last.jpg' },
    { name: 'Sky Terrace', beds: '4 bed',         baths: '4.5 bath', size: '390 m²', floors: 'Levels 39–42', from: '$6.90M', status: 'By enquiry', image: 'assets/img/tower-first.jpg' },
  ],

  /* Where the floor plan sits inside the final video frame (fractions). Used to
     centre & scale the plan beside the info panel. */
  plan: { bbox: { x0: 0.085, x1: 0.905, y0: 0.04, y1: 0.96 } },

  /* ---------- Rooms: one clip per hotspot. hotspot = position on the floor plan ---------- */
  rooms: [
    {
      id: 'living',
      title: 'Great room',
      video: 'assets/video/living.mp4',
      poster: 'assets/img/living-last.jpg',
      hotspot: { x: 0.375, y: 0.485 },
      features: ['Glass from floor to ceiling', 'Stone island for hosting', 'Wide oak boards underfoot'],
    },
    {
      id: 'bedroom',
      title: 'Main suite',
      video: 'assets/video/bedroom.mp4',
      poster: 'assets/img/bedroom-last.jpg',
      hotspot: { x: 0.766, y: 0.575 },
      features: ['Private balcony over the bay', 'Fitted wardrobes & shelving', 'Sheer and blackout curtains'],
    },
    {
      id: 'bath',
      title: 'Spa bath',
      video: 'assets/video/bath.mp4',
      poster: 'assets/img/bath-last.jpg',
      hotspot: { x: 0.672, y: 0.345 },
      features: ['Deep freestanding tub', 'Walk-in rain shower', 'Backlit mirror, double vanity'],
    },
  ],
};

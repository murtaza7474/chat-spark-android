// Chat Spark design system — ONE shared theme for the whole app.
//
// The splash / login scene (src/wabi.tsx) is warm peach and cream, so
// the inside of the app is now the same palette: cream canvas, warm
// paper cards, espresso ink, and one warm terracotta accent. The old
// premium-light theme (cold white #F8FAFC, bright blue #5865F2) is gone
// — the inside finally feels like the same app as the splash.
//
// Fonts: the elegant serif (Playfair Display) is for HEADINGS ONLY
// ("Chats", screen titles, modal titles, empty states). Messages, body
// text, names and buttons use the phone's clean system sans — no
// fontFamily set — so long chats stay readable.
//
// Every screen reads from here. Do not hard-code colours in screens.

export const COLORS = {
  // Core surfaces — the Wabi canvas, all the way through the app.
  bg: '#FDF6EE', // warm cream (WABI.bgBottom)
  surface: '#FFFDF9', // warm paper white (WABI.card)
  surface2: '#FBEEDF', // deeper warm tint — inputs, idle buttons
  border: '#F3E2D3', // warm hairline (WABI.cardBorder)
  text: '#3A2A20', // deep espresso ink (WABI.ink)
  dim: '#7A5C4A', // soft espresso (WABI.inkSoft)
  placeholder: '#A08A78', // faint espresso (WABI.inkFaint)
  // One warm accent — buttons, badges, links, my bubbles.
  accent: '#B5502A', // warm terracotta; white text on it is ~5:1
  accentDark: '#96421F',
  accentSoft: '#FBE9DF', // soft terracotta tint — chips, highlights
  danger: '#D64541', // warm red
  dangerSoft: '#FDECEA',
  presence: '#2FA36B', // warm green for the online dot
  // Message bubbles: warm terracotta for mine, white for theirs.
  bubbleMine: '#B5502A',
  bubbleOther: '#FFFFFF',
  // Text on the accent colour
  textOnAccent: '#FFFDF9',
  // Muted text on the accent bubble
  bubbleMineMeta: 'rgba(255,253,249,0.85)',
  bubbleMineDelete: 'rgba(255,253,249,0.85)',
  // Modal scrim — warm, not cold
  scrim: 'rgba(58,42,32,0.45)',
} as const;

/** 4pt spacing scale. */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Corner radii. Cards 20–28, bubbles 18–20, buttons 14. */
export const RADII = {
  button: 14,
  input: 14,
  card: 20,
  sheet: 28,
  bubble: 20,
  bubbleTail: 6,
  pill: 999,
} as const;

/** Soft ambient shadows — warm and restrained, never heavy. */
export const SHADOWS = {
  card: {
    shadowColor: '#3A2A20',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  sheet: {
    shadowColor: '#3A2A20',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 10,
  },
  bubble: {
    shadowColor: '#3A2A20',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  fab: {
    shadowColor: '#B5502A',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
} as const;

/**
 * Animation durations (ms). Long enough to be genuinely seen, short
 * enough never to feel slow. The previous 280ms fades were invisible;
 * these are the durations the redesign is built on.
 */
export const DURATIONS = {
  press: 150, // button feedback 150–200ms
  pressOut: 180,
  icon: 220, // icon interactions 200–250ms
  message: 300, // message entrance 250–350ms
  modal: 350, // modal transitions 300–400ms
  screen: 400, // screen transitions 350–450ms
  sheet: 350, // bottom sheets 300–400ms
  splash: 900, // splash introduction 700–1000ms
  stagger: 70, // delay between staggered list/field entrances
} as const;

export const TAGLINE = 'Private conversations. No unnecessary noise.';
export const FOOTER = 'Made by Murtaza';
export const STUDIO = 'Slicen Studio';
export const MAX_MESSAGE_CHARS = 4000;

/**
 * Wabi-inspired onboarding palette — peach and cream, warm espresso ink.
 * The splash / login scene (src/wabi.tsx) reads these directly. COLORS
 * above is the same palette, generalised for every screen.
 */
export const WABI = {
  // Canvas background: warm peach at the top melting into cream.
  bgTop: '#FDEFE6',
  bgMid: '#FBE4D6',
  bgBottom: '#FDF6EE',
  // Soft warm wash blobs behind the headline.
  washRose: '#FBD9CE',
  washApricot: '#FBD9A8',
  // Editorial ink — deep espresso, never pure black.
  ink: '#3A2A20',
  inkSoft: '#7A5C4A',
  inkFaint: '#A08A78',
  // The login card: warm paper white.
  card: '#FFFDF9',
  cardBorder: '#F3E2D3',
  // Floating bubble colours (glossy, Wabi-style).
  bubbleRose: '#F6A8B8',
  bubbleSky: '#A8D8EA',
  bubbleLilac: '#C9B8F0',
  bubbleMint: '#B8E6C8',
  bubbleAmber: '#FBD9A0',
} as const;

/**
 * Playfair Display (loaded with expo-font). Falls back to system serif.
 * HEADINGS ONLY — see the note at the top of this file. Body and
 * message text deliberately set no fontFamily (system sans).
 */
export const FONTS = {
  serif: 'PlayfairDisplay_700Bold',
  serifBlack: 'PlayfairDisplay_900Black',
  serifRegular: 'PlayfairDisplay_400Regular',
  serifItalic: 'PlayfairDisplay_400Regular_Italic',
} as const;

// Chat Spark design system — premium light theme.
// One source of truth for colour, spacing, radii, shadows and motion.
// Every screen reads from here so the whole app feels like one product.

export const COLORS = {
  // Core surfaces (user's tokens)
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surface2: '#F1F5F9',
  border: '#E5EAF1',
  text: '#111827',
  dim: '#64748B',
  accent: '#5865F2',
  accentDark: '#4752D8',
  cyan: '#65D5E8',
  // Soft tints of the accent, for chips, highlights and the logo halo
  accentSoft: '#E8EAFD',
  cyanSoft: '#DFF6FB',
  danger: '#EF4444',
  dangerSoft: '#FDECEC',
  presence: '#22C55E',
  // Message bubbles
  bubbleMine: '#5865F2',
  bubbleOther: '#FFFFFF',
  // Text on the accent colour
  textOnAccent: '#FFFFFF',
  // Muted text on the accent bubble
  bubbleMineMeta: 'rgba(255,255,255,0.8)',
  bubbleMineDelete: 'rgba(255,255,255,0.85)',
  // Modal scrim
  scrim: 'rgba(15,23,42,0.45)',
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

/** Soft ambient shadows — light and restrained, never heavy. */
export const SHADOWS = {
  card: {
    shadowColor: '#111827',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  sheet: {
    shadowColor: '#111827',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 10,
  },
  bubble: {
    shadowColor: '#111827',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  fab: {
    shadowColor: '#5865F2',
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
export const MAX_MESSAGE_CHARS = 4000;

/**
 * Wabi-inspired onboarding palette — peach and cream, warm espresso ink.
 * Used ONLY by the splash / login onboarding scene (src/wabi.tsx).
 * The rest of the app keeps the premium light theme above.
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

/** Playfair Display (loaded with expo-font). Falls back to system serif. */
export const FONTS = {
  serif: 'PlayfairDisplay_700Bold',
  serifBlack: 'PlayfairDisplay_900Black',
  serifRegular: 'PlayfairDisplay_400Regular',
  serifItalic: 'PlayfairDisplay_400Regular_Italic',
} as const;

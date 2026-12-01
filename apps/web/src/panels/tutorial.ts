// First-run tutorial (V1.0): the steps and where the step card goes. Pure, so it can be tested
// without a browser; the component is Tutorial.tsx.

export interface TutorialStep {
  title: string;
  /** Paragraphs of the step text. */
  body: string[];
  /** CSS selector of the element to highlight; none means a centred card. */
  target?: string;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    title: 'Welcome to AI Studio Manager',
    body: [
      'This app shows your Claude Code work as a studio campus. It watches what your sessions do and maps it to the rooms of your projects, whatever kind of project they are.',
      'Everything runs on this computer. Nothing is sent to the internet, and your project folders are only read, never changed by the app.',
      'This short tour shows the main parts. You can open it again at any time with the Tutorial button in the top bar.',
    ],
  },
  {
    title: 'The studio campus',
    target: '.world',
    body: [
      'Each registered project is a studio on its own island. Headquarters is in the middle; every room on the two arms shows one folder of the project.',
      'Workers are Claude Code sessions. They walk to the room of the folder they work in, and gather at the fountain park when they are idle.',
      'Left-drag to orbit, right-drag to pan, press the wheel to orbit around the point under the pointer, scroll to zoom. Click a worker to follow it, or a room to inspect it.',
    ],
  },
  {
    title: 'Projects',
    target: '.cities',
    body: [
      'Your projects are listed here. Click one to fly to its studio. Rooms opens the layout: rename rooms, drag them to another place or arm, and link each room to any folder of the project.',
      'Reception collects sessions that run outside any registered project.',
    ],
  },
  {
    title: 'Register a project',
    target: '.cities form.register',
    body: [
      'Type the folder of any project (a game, a house design, a budget) and press Register. The app reads its folder names to make the rooms, scans it read-only for an inventory, and builds a studio for it.',
      'Only register folders you have the right to use.',
    ],
  },
  {
    title: 'Agents',
    target: '.agents',
    body: [
      'Every session with its state, department and current activity. Click a row to select the worker in the campus.',
      'Labels tell you where a fact comes from: OBS is observed from a real event, INF is inferred, DEMO is simulated, CMD marks a session started from the command center.',
    ],
  },
  {
    title: 'Blockers and events',
    target: '.right',
    body: [
      'Blockers shows what is waiting for you, for example a session that asks for permission. Answer it in Claude Code itself.',
      'The event feed lists the latest activity as it arrives.',
    ],
  },
  {
    title: 'Views',
    target: '.view-tabs',
    body: [
      'City 3D is the campus. Ops 2D is a compact grid of all departments. Board holds tasks per department.',
      'Command lets you give a Claude Code session an order in a registered project. Every start is confirmed by you, runs as Plan only unless you choose Edit files, and is written to an audit log.',
    ],
  },
  {
    title: 'Status',
    target: '.status-strip',
    body: [
      'Server: the connection to the local server. Hooks: when the monitor plugin last reported. Registry: open Claude Code sessions found on this computer.',
    ],
  },
  {
    title: 'Try the demo',
    target: '.demo-controls',
    body: [
      'Start demo fills the campus with simulated activity so you can see how it works before you connect Claude Code. Demo data is always marked DEMO.',
      'Clear demo removes it again.',
    ],
  },
  {
    title: 'Settings',
    target: '.settings-button',
    body: [
      'Install the monitor plugin here to see live Claude Code activity. You confirm every change, and your Claude Code settings are backed up first.',
      'Settings also has sounds (volume and off switch), the room layout, what stands in the fountain, automatic updates and start with Windows (desktop app), data export and deleting all app data.',
    ],
  },
  {
    title: 'You are ready',
    body: [
      'In the desktop app, closing the window keeps it running in the system tray. Right-click the tray icon to quit.',
      'AI Studio Manager is free software under the MIT License, provided as is and used at your own risk. See the licence and disclaimer in the app folder.',
      'Open this tour again with the Tutorial button in the top bar.',
    ],
  },
];

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const CARD_WIDTH = 340;
const GAP = 14;
const MARGIN = 12;

/**
 * Places the step card next to the highlighted element: to the right, left, below or above, whichever
 * fits first; otherwise centred near the bottom. Always inside the viewport.
 */
export function placeCard(target: Rect | null, cardHeight: number, vw: number, vh: number): { left: number; top: number } {
  const clampX = (x: number) => Math.max(MARGIN, Math.min(x, vw - CARD_WIDTH - MARGIN));
  const clampY = (y: number) => Math.max(MARGIN, Math.min(y, vh - cardHeight - MARGIN));
  if (!target) return { left: clampX((vw - CARD_WIDTH) / 2), top: clampY((vh - cardHeight) / 2) };
  const right = target.left + target.width;
  const bottom = target.top + target.height;
  if (right + GAP + CARD_WIDTH + MARGIN <= vw) return { left: right + GAP, top: clampY(target.top) };
  if (target.left - GAP - CARD_WIDTH >= MARGIN) return { left: target.left - GAP - CARD_WIDTH, top: clampY(target.top) };
  if (bottom + GAP + cardHeight + MARGIN <= vh) return { left: clampX(target.left), top: bottom + GAP };
  if (target.top - GAP - cardHeight >= MARGIN) return { left: clampX(target.left), top: target.top - GAP - cardHeight };
  return { left: clampX((vw - CARD_WIDTH) / 2), top: clampY(vh - cardHeight - 40) };
}

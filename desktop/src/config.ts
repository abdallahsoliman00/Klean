// The desktop app's constants in one place, like backend/internal/config.

/** The Go server, shipped in the app's resources (electron-builder's extraResources).
    Not "klean": macOS and Windows would take it for the app's "Klean". */
export const SERVER_NAME = 'klean-server';
/** Where the server is in a build that isn't packaged: desktop/binaries/klean-server-<arch>. */
export const DEV_SERVER_DIR = 'binaries';
/** The server only listens on this machine. */
export const HOST = '127.0.0.1';
/** The environment variable that hands the server its token (backend/main.go). */
export const TOKEN_ENV = 'KLEAN_TOKEN';
/** Random bytes in a token; it is sent as hex. */
export const TOKEN_BYTES = 32;

/** What the server answers on, and what it says to show it is Klean
    (config.AppID and config.SessionPath / config.TokenParam in the backend). */
export const HEALTH_PATH = '/api/health';
export const HEALTH_APP = '"app":"klean"';
export const SESSION_PATH = '/api/session';
export const TOKEN_PARAM = 'token';

/** How long the server may take to start, and how often it is asked (ms). */
export const READY_TIMEOUT = 30_000;
export const READY_POLL = 100;
export const HEALTH_TIMEOUT = 1_000;
/** How long the server gets to stop by itself (its own grace is 3 s) before it is killed (ms). */
export const STOP_GRACE = 6_000;
/** The most of the server's error output kept, to show if it fails to start. */
export const STDERR_MAX = 8 << 10;

/** The windows' title and size in logical pixels. */
export const WINDOW_TITLE = 'Klean';
export const WINDOW_SIZE = { width: 1280, height: 840 };
export const WINDOW_MIN_SIZE = { minWidth: 480, minHeight: 400 };
/** The zoom steps Ctrl + and Ctrl - move through, as Chrome's; 1 is actual size (Ctrl 0). */
export const ZOOM_FACTORS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
/** Where the zoom level is kept, in the app's data folder. */
export const ZOOM_FILE = 'zoom.json';
/** The page shown while the server starts (desktop/loading), from the app's root. */
export const LOADING_PAGE = 'loading/index.html';
/** The window icon on Linux; macOS and Windows take the bundle's. */
export const WINDOW_ICON = 'icons/icon.png';

/** The commands Klean's pages may call (frontend/src/api/desktop.ts), and nothing else. */
export const COMMANDS = ['check_update', 'install_update', 'restart_app', 'show_download'] as const;
export type Command = (typeof COMMANDS)[number];

/** Where the page hears that a download has ended (preload.ts names it too: a sandboxed preload can't import this file). */
export const DOWNLOAD_CHANNEL = 'download_end';
/** BrowserWindow.setProgressBar's values for no bar and for a bar of unknown length. */
export const PROGRESS_NONE = -1;
export const PROGRESS_UNKNOWN = 2;

/** Links the app hands to the default browser. */
export const EXTERNAL_PROTOCOLS = ['http:', 'https:', 'mailto:'];

/** Where a release's notes are; the version follows. */
export const RELEASE_PAGE = 'https://github.com/abdallahsoliman00/Klean/releases/tag/v';

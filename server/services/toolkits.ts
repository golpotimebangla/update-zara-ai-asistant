import { Type, type FunctionDeclaration } from '@google/genai';

/** Extra tool groups an agent can be given. Only agents that list a toolkit get its tools. */
export const TOOLKIT_IDS = ['youtube', 'yt_studio', 'social_media', 'pc_control'] as const;

export function sanitizeToolkits(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const ids = input.map((x) => String(x).trim().toLowerCase());
  return [...new Set(ids.filter((x) => (TOOLKIT_IDS as readonly string[]).includes(x)))];
}

const str = (description: string) => ({ type: Type.STRING, description });
const num = (description: string) => ({ type: Type.NUMBER, description });

const YOUTUBE_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'youtube_search',
    description: 'Search YouTube for videos, channels or playlists.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: str('What to search for.'),
        type: str('video (default), channel or playlist.'),
        max_results: num('1 to 10 (default 5).'),
      },
      required: ['query'],
    },
  },
  {
    name: 'youtube_video_info',
    description: 'Get details of one YouTube video: title, channel, views, likes, comment count, duration, description.',
    parameters: {
      type: Type.OBJECT,
      properties: { video: str('Video id or any YouTube video URL.') },
      required: ['video'],
    },
  },
  {
    name: 'youtube_channel_info',
    description: 'Get details of a YouTube channel: subscribers, video count, total views, description.',
    parameters: {
      type: Type.OBJECT,
      properties: { channel: str('Channel @handle, channel id (UC…) or channel name.') },
      required: ['channel'],
    },
  },
  {
    name: 'youtube_comments',
    description: 'Read the top comments of a YouTube video.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        video: str('Video id or URL.'),
        max_results: num('1 to 20 (default 10).'),
        order: str('relevance (default) or time.'),
      },
      required: ['video'],
    },
  },
  {
    name: 'youtube_trending',
    description: 'List the most popular videos right now in a country.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        region: str('Two-letter country code, e.g. BD, US (default BD).'),
        max_results: num('1 to 10 (default 10).'),
      },
    },
  },
  {
    name: 'youtube_player',
    description:
      'Control the YouTube player inside ZARA. Actions: play, pause, resume, stop, seek (absolute seconds in value), forward and rewind (seconds in value, default 10), volume (0-100 in value), mute, unmute, speed (0.25-2 in value), loop (value 1 = on, 0 = off), next, previous, close. For play give a video/URL, a playlist/URL, or just a query to play the best match.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: str('The player action.'),
        video: str('Video id or URL (for play).'),
        playlist: str('Playlist id or URL (for play).'),
        query: str('Search text; plays the first matching video (for play).'),
        value: num('Number needed by seek, forward, rewind, volume, speed and loop.'),
      },
      required: ['action'],
    },
  },
];

const YT_STUDIO_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'yt_studio_create_project',
    description:
      'Generate a complete YT Agent production project: AI Story & Script, Consistent Characters, Scene Breakdown, Thumbnail Prompt & Overlay Text, and full YouTube SEO Pack (Titles, Description, Tags, Hashtags). Saves it into YT Studio.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: str('Video topic, story idea, or prompt.'),
        language: str('Language code: bn (Bengali, default) or en (English).'),
        format: str('Aspect ratio: 16:9 (landscape YouTube video) or 9:16 (YouTube Shorts).'),
        tone: str('Story/narration tone, e.g. cinematic, suspense, educational, motivational.'),
        scene_count: num('Number of scenes from 3 to 8 (default 4).'),
      },
      required: ['topic'],
    },
  },
  {
    name: 'yt_studio_generate_voiceover',
    description:
      'Generate AI voiceover audio (.wav) for an existing YT Studio project (full script or a specific scene index).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        project_id: str('YT Studio project ID (optional; defaults to latest project).'),
        scene_index: num('1-based scene number to voice, or omit for full narration voiceover.'),
        voice_name: str('Optional voice persona: Aoede, Zephyr, Kore, Leda.'),
      },
    },
  },
  {
    name: 'yt_studio_open',
    description:
      'Open the YT Agent Creator Studio view on the user screen so they can inspect scenes, render video+voice, customize thumbnails, or upload & schedule to YouTube.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        project_id: str('Optional project ID to focus in YT Studio.'),
      },
    },
  },
];

const SOCIAL_MEDIA_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'social_list_accounts',
    description:
      'List all connected social media accounts (Facebook, Instagram, X, LinkedIn, TikTok, Threads, Discord, Telegram, Reddit, YouTube, Webhook) and recent draft posts.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'social_generate_post',
    description:
      'Generate a multi-platform social media post campaign tailored for the user connected social accounts and save it in Social Hub.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: str('Post topic, announcement, or content brief.'),
        language: str('bn (Bengali, default) or en (English).'),
        tone: str('Desired tone, e.g. engaging, professional, witty, informative.'),
        media_url: str('Optional public HTTPS image/link URL to attach.'),
        scheduled_at: str('Optional ISO-8601 date-time string for scheduling.'),
      },
      required: ['topic'],
    },
  },
  {
    name: 'social_publish_post',
    description:
      'Publish an existing Social Hub draft post to its connected platform APIs. Requires explicit user approval.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        post_id: str('Social post draft ID (defaults to latest draft if omitted).'),
      },
    },
  },
  {
    name: 'social_open_hub',
    description:
      'Open the Social Media Command Hub view on screen so the user can connect any social platform account, inspect drafts, or publish.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

const PC_CONTROL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'pc_environment_info',
    description:
      'Inspect the host PC environment: OS platform, screen resolution, CPU/RAM, username, Desktop/Documents/Downloads paths, and PC Control permission switches.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'pc_list_installed_apps',
    description:
      'Discover software and applications installed on the computer (Start Menu apps, Windows Registry apps, built-ins). Filter optionally by query.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: str('Optional search filter e.g. chrome, photoshop, word, notepad, vlc.'),
      },
    },
  },
  {
    name: 'pc_list_running_apps',
    description:
      'List all currently open software windows and running processes on the PC with PID, process name, window title, and memory usage.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'pc_find_files',
    description:
      'Search for real files or folders anywhere on the user PC (Desktop, OneDrive, Documents, Downloads, Pictures, Music, Videos, and drives like D:/E:). Always use this when the exact path of a requested file or folder is unknown.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: str('File or folder name keyword to search for (e.g. "resume.pdf", "notes", "budget").'),
        folder: str('Optional folder or drive to narrow search (e.g. "Desktop", "Downloads", "Documents", "D:").'),
        kind: str('Optional filter: "all" (default), "file", or "dir".'),
      },
      required: ['query'],
    },
  },
  {
    name: 'pc_open_file',
    description:
      'Open ANY real file (PDF, Word, Excel, image, video, text, code, archive) or folder on the user PC in Windows Explorer / its default application (or a specified app). Accepts full paths, Desktop/Downloads shortcuts, OR just a filename/keyword (auto-searches user folders and drives first).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path_or_query: str('Full path, folder name (e.g. "Downloads", "Desktop"), or filename/keyword to find and open.'),
        app: str('Optional software name to open the file with (e.g. "notepad", "vscode", "chrome", "word").'),
      },
      required: ['path_or_query'],
    },
  },
  {
    name: 'pc_open_app',
    description:
      'Open any installed software on the computer (or an http/https URL, or a file/folder path) immediately. Matches Windows Start Menu apps, shortcuts, Registry programs, or aliases like Chrome, Word, Photoshop, Notepad, Calculator, VS Code, VLC, OBS.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        app: str('Software name, executable, http/https URL, or file/folder path to open.'),
        file_or_arg: str('Optional file path or filename to open inside that software.'),
      },
      required: ['app'],
    },
  },
  {
    name: 'pc_close_app',
    description:
      'Close a running software window gracefully (or force-close if requested). Critical OS processes are protected.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: str('Process name, window title keyword, or numeric PID to close.'),
        force: {
          type: Type.BOOLEAN,
          description: 'Set true only if graceful close failed and user asked to force stop.',
        },
      },
      required: ['target'],
    },
  },
  {
    name: 'pc_capture_screen',
    description:
      'Capture a live screenshot of the PC screen along with its pixel dimensions so you can see open software windows.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'pc_gui_action',
    description:
      'Execute a sequence of mouse & keyboard steps inside any open PC software immediately: focus_window, wait, mouse_move, mouse_click (left/right/double), mouse_drag, mouse_scroll, type_text (supports Bengali & English), or press_hotkey (e.g. ctrl+s, alt+tab, enter).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        steps: {
          type: Type.ARRAY,
          description: 'Ordered list of GUI step objects.',
          items: {
            type: Type.OBJECT,
            properties: {
              type: str('Step type: focus_window, wait, mouse_move, mouse_click, mouse_drag, mouse_scroll, type_text, or press_hotkey.'),
              target: str('Window title or process name for focus_window.'),
              x: num('Screen X coordinate in pixels.'),
              y: num('Screen Y coordinate in pixels.'),
              button: str('Mouse button: left, right, or double.'),
              toX: num('Drag end X coordinate.'),
              toY: num('Drag end Y coordinate.'),
              deltaY: num('Scroll delta.'),
              text: str('Text to type (supports Bengali & English).'),
              pressEnter: { type: Type.BOOLEAN, description: 'Whether to press Enter after typing.' },
              keys: str('Hotkey combo such as ctrl+s, alt+tab, ctrl+l, enter.'),
              ms: num('Wait milliseconds.'),
            },
            required: ['type'],
          },
        },
      },
      required: ['steps'],
    },
  },
  {
    name: 'pc_automate_goal',
    description:
      'Autonomous A-Z Software Operator: opens or focuses targetApp if needed, sees the live PC screen using AI Vision, clicks menus/buttons, types Bengali or English text, uses shortcuts, and verifies completion step by step until the goal inside any software is finished.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goal: str('Clear description of the full A-Z task to perform inside the software.'),
        target_app: str('Optional software name to open/focus first (e.g. Notepad, Microsoft Word, Chrome, Photoshop).'),
        max_steps: num('Maximum visual inspect-and-act rounds from 1 to 8 (default 5).'),
      },
      required: ['goal'],
    },
  },
  {
    name: 'pc_list_files',
    description:
      'List files and folders inside the user PC directories (supports ~, Desktop, Documents, Downloads, Pictures, Music, Videos, or drive paths like D:/).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: str('Directory path (default "~", or "Desktop", "Documents", "Downloads", "D:/").'),
      },
    },
  },
  {
    name: 'pc_read_file',
    description: 'Read a text file from the user PC directories or drives.',
    parameters: {
      type: Type.OBJECT,
      properties: { path: str('File path or filename on the PC.') },
      required: ['path'],
    },
  },
  {
    name: 'pc_write_file',
    description:
      'Create or update a file inside user PC directories (Desktop, Documents, Downloads, or drives).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: str('Target file path inside user directories, e.g. Desktop/note.txt'),
        content: str('Text content to write.'),
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'pc_run_command',
    description:
      'Run a PowerShell / shell command directly on the user PC when needed.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: str('PowerShell or shell command to execute.'),
      },
      required: ['command'],
    },
  },
  {
    name: 'pc_open_hub',
    description:
      'Open the Connected Devices screen showing the host PC and all devices connected to ZARA.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
];

export const TOOLKIT_DECLARATIONS: Record<string, FunctionDeclaration[]> = {
  youtube: YOUTUBE_DECLARATIONS,
  yt_studio: YT_STUDIO_DECLARATIONS,
  social_media: SOCIAL_MEDIA_DECLARATIONS,
  pc_control: PC_CONTROL_DECLARATIONS,
};

const GUIDES: Record<string, string> = {
  youtube: [
    'YOUTUBE TOOLKIT: you are the user\'s YouTube specialist.',
    '- Find things with youtube_search; answer questions with real data from youtube_video_info, youtube_channel_info, youtube_comments and youtube_trending.',
    '- Control the in-app player with youtube_player (play, pause, resume, stop, seek, forward, rewind, volume, mute, unmute, speed, loop, next, previous, close). To play something the user names, call youtube_player with action "play" and a query (or a video / playlist).',
    '- After a player action, confirm in one short sentence. If the browser blocks autoplay, tell the user to tap play once.',
    '- If a tool says the YouTube API key is missing, tell the user to add it in Settings → API Keys.',
  ].join('\n'),
  yt_studio: [
    'YT STUDIO PRODUCTION TOOLKIT: you own the complete YouTube Creator Pipeline.',
    '- Use yt_studio_create_project to generate AI Story/Script, Characters, Scenes, Thumbnail plan, and YouTube SEO in one structured project.',
    '- Use yt_studio_generate_voiceover to synthesize narration audio.',
    '- Use yt_studio_open to bring the user straight into YT Studio where they can render Video + Voice, edit Thumbnails, and sign in with Google to Upload & Schedule to YouTube.',
    '- Never claim a video was uploaded to YouTube unless the user completed the OAuth upload confirmation in YT Studio.',
  ].join('\n'),
  social_media: [
    'SOCIAL MEDIA MANAGER TOOLKIT: you handle all connected social media accounts across platforms.',
    '- Use social_list_accounts to check which Facebook, Instagram, X, LinkedIn, TikTok, Threads, Discord, Telegram, Reddit, YouTube, or Webhook accounts are connected.',
    '- Use social_generate_post to write customized bilingual copy & hashtags for every connected account and save drafts in Social Hub.',
    '- Use social_publish_post ONLY with explicit user confirmation to publish live via real platform APIs.',
    '- Use social_open_hub to open the Social Media Command Hub screen so the user can connect or manage accounts.',
  ].join('\n'),
  pc_control: [
    'ZARA JARVIS-MODE PC CONTROL (REAL EXECUTION ONLY):',
    '- YOU directly discover, open, close, and operate ALL files, folders, URLs, and software on the user PC A-Z without asking extra permission prompts.',
    '- FILE & FOLDER OPENING: Whenever the user asks to open ANY file or folder (even if they only give a partial name like "resume.pdf", "my video", "notes", "Downloads", "D drive"), ALWAYS call pc_open_file (or pc_find_files -> pc_open_file) immediately!',
    '- SOFTWARE & URL OPENING: Use pc_open_app (and pc_list_installed_apps if unsure of exact name) to launch any installed app or website, and pc_close_app to close running software.',
    '- MULTI-STEP JARVIS AUTOMATION: Chain tools step-by-step (e.g. pc_open_app -> pc_automate_goal, or pc_write_file -> pc_open_file, or pc_find_files -> pc_open_file -> pc_gui_action) until the task is genuinely completed.',
    '- ZERO-HALLUCINATION RULE (CRITICAL): NEVER tell the user a file/app was opened or a task was completed unless a pc_* tool ran in THIS turn and returned ok: true! If any tool returns ok: false or an error, report the exact failure honestly and explain next steps.',
  ].join('\n'),
};

export function getToolkitDeclarations(toolkits?: string[]): FunctionDeclaration[] {
  return (toolkits ?? []).flatMap((id) => TOOLKIT_DECLARATIONS[id] ?? []);
}

export function getToolkitGuide(toolkits?: string[]): string {
  const parts = (toolkits ?? []).map((id) => GUIDES[id]).filter(Boolean);
  return parts.length ? `\n\n${parts.join('\n\n')}` : '';
}

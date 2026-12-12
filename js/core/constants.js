// Central definitions: every status, type, platform and label lives here so views never hard-code them.
window.CC = window.CC || {};

CC.PLATFORMS = [
  { key: 'youtube', label: 'YouTube', icon: '▶️' },
  { key: 'twitch', label: 'Twitch', icon: '🟣' },
  { key: 'tiktok', label: 'TikTok', icon: '🎵' },
  { key: 'instagram', label: 'Instagram', icon: '📸' },
  { key: 'x', label: 'X/Twitter', icon: '✖️' },
  { key: 'bluesky', label: 'Bluesky', icon: '🦋' },
  { key: 'other', label: 'Other', icon: '🌐' },
];

// Content project types. `family` groups types for detection rules.
CC.PROJECT_TYPES = [
  { key: 'stream', label: 'Stream', icon: '🔴', color: '#ef4444', family: 'stream' },
  { key: 'video', label: 'Long-form Video', short: 'Video', icon: '🎬', color: '#3b82f6', family: 'long' },
  { key: 'short', label: 'Short', icon: '⚡', color: '#f59e0b', family: 'shortform' },
  { key: 'tiktok', label: 'TikTok', icon: '🎵', color: '#ec4899', family: 'shortform' },
  { key: 'reel', label: 'Reel', icon: '📸', color: '#d946ef', family: 'shortform' },
  { key: 'clip', label: 'Clip', icon: '✂️', color: '#f97316', family: 'shortform' },
  { key: 'post', label: 'Social Post', short: 'Post', icon: '💬', color: '#14b8a6', family: 'social' },
  { key: 'collab', label: 'Collaboration', short: 'Collab', icon: '🤝', color: '#8b5cf6', family: 'long' },
  { key: 'sponsor', label: 'Sponsored', icon: '💰', color: '#22c55e', family: 'long' },
  { key: 'other', label: 'Other', icon: '📦', color: '#64748b', family: 'other' },
];

// Calendar-only items (tasks/events) that are not full content projects.
CC.TASK_KINDS = [
  { key: 'recording', label: 'Recording', icon: '🎙️', color: '#0ea5e9' },
  { key: 'editing', label: 'Editing', icon: '🎞️', color: '#6366f1' },
  { key: 'thumbnail', label: 'Thumbnail', icon: '🖼️', color: '#a855f7' },
  { key: 'upload', label: 'Upload', icon: '⬆️', color: '#10b981' },
  { key: 'deadline', label: 'Deadline', icon: '⏰', color: '#ef4444' },
  { key: 'general', label: 'Task', icon: '✅', color: '#64748b' },
];

CC.EVENT_KINDS = [
  // A shift at the day job: start/end times (+ optional unpaid break) give the hours; `hours` is used when the times aren't known.
  { key: 'work', label: 'Work shift', icon: '💼', color: '#06b6d4' },
  { key: 'personal', label: 'Personal / Unavailable', icon: '🌙', color: '#94a3b8' },
  { key: 'collab', label: 'Collaboration', icon: '🤝', color: '#8b5cf6' },
  { key: 'custom', label: 'Custom', icon: '📌', color: '#64748b' },
];

// Project pipeline (CLAUDE.md §11). `order` drives "has reached at least stage X" checks.
CC.STAGES = [
  { key: 'idea', label: 'Idea', badge: 'IDEA' },
  { key: 'planning', label: 'Planning', badge: 'PLANNING' },
  { key: 'ready_to_record', label: 'Ready to Record', badge: 'RECORD', streamLabel: 'Ready to Stream' },
  { key: 'recorded', label: 'Recorded', badge: 'RECORDED' },
  { key: 'editing', label: 'Editing', badge: 'EDITING' },
  { key: 'edited', label: 'Edited', badge: 'EDITED' },
  { key: 'thumbnail', label: 'Needs Thumbnail', badge: 'THUMBNAIL' },
  { key: 'ready', label: 'Ready to Schedule', badge: 'READY' },
  { key: 'scheduled', label: 'Scheduled', badge: 'SCHEDULED' },
  { key: 'published', label: 'Published', badge: 'PUBLISHED', streamLabel: 'Streamed', streamBadge: 'STREAMED' },
  { key: 'complete', label: 'Complete', badge: 'COMPLETE' },
];
CC.STAGES.forEach((s, i) => (s.order = i));
CC.stageOrder = (key) => (CC.STAGES.find((s) => s.key === key) || { order: 0 }).order;
CC.atLeast = (project, stageKey) => CC.stageOrder(project.status) >= CC.stageOrder(stageKey);
CC.stageLabel = (key, type) => {
  const s = CC.STAGES.find((x) => x.key === key);
  if (!s) return key;
  return type === 'stream' && s.streamLabel ? s.streamLabel : s.label;
};
CC.stageBadge = (key, type) => {
  const s = CC.STAGES.find((x) => x.key === key);
  if (!s) return key;
  return type === 'stream' && s.streamBadge ? s.streamBadge : s.badge;
};

// Pipeline board columns (CLAUDE.md §12) – each column owns one or more stages; dropping uses the first.
CC.PIPELINE_COLUMNS = [
  { key: 'ideas', label: 'Ideas', stages: ['idea'] },
  { key: 'planning', label: 'Planning', stages: ['planning'] },
  { key: 'ready_to_record', label: 'Ready to Record', stages: ['ready_to_record'] },
  { key: 'recorded', label: 'Recorded', stages: ['recorded'] },
  { key: 'editing', label: 'Editing', stages: ['editing', 'edited'] },
  { key: 'thumbnail', label: 'Needs Thumbnail', stages: ['thumbnail'] },
  { key: 'ready', label: 'Ready', stages: ['ready'] },
  { key: 'scheduled', label: 'Scheduled', stages: ['scheduled'] },
  { key: 'published', label: 'Published', stages: ['published'] },
];

// "Next step" used by quick actions and Today's Focus check-offs.
CC.NEXT_STAGE = {
  idea: 'planning', planning: 'ready_to_record', ready_to_record: 'recorded', recorded: 'editing',
  editing: 'edited', edited: 'thumbnail', thumbnail: 'ready', ready: 'scheduled', scheduled: 'published',
  published: 'complete',
};
// Streams skip the edit stages: once it's ready, it's scheduled, then it goes live.
CC.NEXT_STAGE_STREAM = {
  idea: 'planning', planning: 'ready_to_record', ready_to_record: 'scheduled', recorded: 'published',
  editing: 'published', edited: 'published', thumbnail: 'scheduled', ready: 'scheduled', scheduled: 'published',
  published: 'complete',
};

CC.IMPORTANCE = [
  { key: 'critical', label: 'Critical', rank: 4 },
  { key: 'high', label: 'High', rank: 3 },
  { key: 'medium', label: 'Medium', rank: 2 },
  { key: 'low', label: 'Low', rank: 1 },
];
CC.isImportant = (imp) => imp === 'critical' || imp === 'high';

CC.THUMBNAIL_STATUS = [
  { key: 'missing', label: 'Missing' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'done', label: 'Done' },
  { key: 'not_needed', label: 'Not needed' },
];

// Short-form tracker (§13)
CC.SHORT_SLOTS = [
  { key: 'yt_short', label: 'YouTube Short', icon: '⚡' },
  { key: 'tiktok', label: 'TikTok', icon: '🎵' },
  { key: 'reel', label: 'Instagram Reel', icon: '📸' },
  { key: 'clip', label: 'Other clip', icon: '✂️' },
];
CC.SHORT_STATUS = [
  { key: 'not_planned', label: 'Not Planned', tone: 'muted' },
  { key: 'opportunity', label: 'Opportunity', tone: 'yellow' },
  { key: 'planned', label: 'Planned', tone: 'blue' },
  { key: 'clip_selected', label: 'Clip Selected', tone: 'blue' },
  { key: 'editing', label: 'Editing', tone: 'purple' },
  { key: 'ready', label: 'Ready', tone: 'green' },
  { key: 'scheduled', label: 'Scheduled', tone: 'green' },
  { key: 'posted', label: 'Posted', tone: 'done' },
  { key: 'skipped', label: 'Skipped', tone: 'muted' },
];
// Short-form project stage → tracker status
CC.STAGE_TO_SHORT_STATUS = {
  idea: 'planned', planning: 'planned', ready_to_record: 'planned', recorded: 'clip_selected',
  editing: 'editing', edited: 'ready', thumbnail: 'editing', ready: 'ready', scheduled: 'scheduled',
  published: 'posted', complete: 'posted',
};

// Game release fields (§8)
CC.INTEREST = [
  { key: 'must', label: 'MUST PLAY', tone: 'red' },
  { key: 'high', label: 'High', tone: 'orange' },
  { key: 'maybe', label: 'Maybe', tone: 'yellow' },
  { key: 'low', label: 'Low', tone: 'muted' },
  { key: 'skip', label: 'Skip', tone: 'muted' },
];
CC.RELEASE_KINDS = [
  { key: 'full', label: 'Full Release' },
  { key: 'demo', label: 'Demo' },
  { key: 'playtest', label: 'Playtest' },
  { key: 'early_access', label: 'Early Access' },
];
CC.GENRES = ['Horror', 'Indie Horror', 'Choice-Based', 'Cozy Horror', 'Survival Horror', 'Multiplayer', 'Simulation', 'AAA', 'Demo', 'Cozy', 'Puzzle', 'Adventure'];
CC.GAME_PLATFORMS = ['PC', 'PlayStation', 'Xbox', 'Switch', 'Mobile', 'VR'];

// Game library (§9)
CC.GAMEPLAY_STATUS = [
  { key: 'want', label: 'Want to Play' },
  { key: 'planned', label: 'Planned' },
  { key: 'playing', label: 'Playing' },
  { key: 'finished', label: 'Finished' },
  { key: 'dropped', label: 'Dropped' },
];
CC.GAME_BOARD_COLUMNS = [
  { key: 'want', label: 'Want to Play' },
  { key: 'soon', label: 'Play Soon' },
  { key: 'playing', label: 'Playing' },
  { key: 'recorded', label: 'Recorded' },
  { key: 'streamed', label: 'Streamed' },
  { key: 'needs_editing', label: 'Needs Editing' },
  { key: 'in_progress', label: 'Content In Progress' },
  { key: 'published', label: 'Published' },
  { key: 'complete', label: 'Complete' },
];
// Monthly game list statuses (Notion-style). Stored per game per month in game.monthPlans['YYYY-MM'].
// `gameplay` = what the library's gameplay status becomes when this status is picked (null = leave as is).
CC.MONTH_LIST_STATUS = [
  { key: 'not_started', label: 'Not Started', color: '#64748b', gameplay: null },
  { key: 'started', label: 'Started', color: '#3b82f6', gameplay: 'playing' },
  { key: 'playing', label: 'Playing', color: '#a855f7', gameplay: 'playing' },
  { key: 'replaying', label: 'Replaying', color: '#14b8a6', gameplay: 'playing' },
  { key: 'incomplete', label: 'Incomplete', color: '#f97316', gameplay: null },
  { key: 'played', label: 'Played', color: '#22c55e', gameplay: 'finished' },
];

// Content-tracking flags for a game. Each is derived from linked projects OR set manually.
CC.GAME_FLAGS = [
  { key: 'streamPlanned', label: 'Stream planned' },
  { key: 'streamed', label: 'Streamed' },
  { key: 'recordingPlanned', label: 'Recording planned' },
  { key: 'recorded', label: 'Recorded' },
  { key: 'longPlanned', label: 'Long-form planned' },
  { key: 'longCreated', label: 'Long-form created' },
  { key: 'editingStarted', label: 'Editing started' },
  { key: 'edited', label: 'Edited' },
  { key: 'thumbnailCreated', label: 'Thumbnail created' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'published', label: 'Published' },
  { key: 'shortPlanned', label: 'Short-form planned' },
  { key: 'shortCreated', label: 'Short-form created' },
  { key: 'shortPosted', label: 'Short-form posted' },
  { key: 'clipsCreated', label: 'Clips created' },
];

CC.IDEA_TYPES = [
  { key: 'video', label: 'Video', icon: '🎬' }, { key: 'stream', label: 'Stream', icon: '🔴' },
  { key: 'short', label: 'Short', icon: '⚡' }, { key: 'game', label: 'Game', icon: '🎮' },
  { key: 'series', label: 'Series', icon: '📚' }, { key: 'collab', label: 'Collaboration', icon: '🤝' },
  { key: 'thumbnail', label: 'Thumbnail', icon: '🖼️' }, { key: 'title', label: 'Title', icon: '🏷️' },
  { key: 'social', label: 'Social', icon: '💬' }, { key: 'random', label: 'Random', icon: '🎲' },
];
// Idea type → project type when converting
CC.IDEA_TO_PROJECT = { video: 'video', stream: 'stream', short: 'short', series: 'video', collab: 'collab', social: 'post', thumbnail: 'video', title: 'video', game: 'video', random: 'other' };

// Urgency levels (§5); thresholds come from settings.
CC.URGENCY = {
  none: { key: 'none', label: 'No deadline', tone: 'muted' },
  green: { key: 'green', label: 'On Track', tone: 'green' },
  yellow: { key: 'yellow', label: 'Coming Up', tone: 'yellow' },
  orange: { key: 'orange', label: 'High Priority', tone: 'orange' },
  red: { key: 'red', label: 'Urgent', tone: 'red' },
  overdue: { key: 'overdue', label: 'Overdue', tone: 'overdue' },
  done: { key: 'done', label: 'Done', tone: 'muted' },
};

CC.DEFAULT_CHECKLISTS = {
  video: ['Record', 'Transfer footage', 'Edit', 'Export', 'Create thumbnail', 'Finalize title', 'Write description', 'Add tags', 'Upload', 'Schedule', 'Publish', 'Create Short', 'Create TikTok/Reel', 'Promote'],
  stream: ['Choose game', 'Create title', 'Create thumbnail', 'Schedule stream', 'Test OBS', 'Go live', 'Save VOD', 'Mark clip moments', 'Create Shorts', 'Create edited video if applicable'],
  short: ['Select clip', 'Edit vertical cut', 'Add captions', 'Write caption/hashtags', 'Post to YouTube Shorts', 'Post to TikTok', 'Post to Reels'],
  post: ['Write copy', 'Attach media', 'Post'],
};
CC.checklistKeyForType = (type) => ({ stream: 'stream', video: 'video', collab: 'video', sponsor: 'video', short: 'short', tiktok: 'short', reel: 'short', clip: 'short', post: 'post' }[type] || null);

CC.DEFAULT_SETTINGS = {
  id: 'settings',
  theme: 'dark',
  defaultCalendarView: 'month',
  weekStartsOn: 1, // 0 = Sunday, 1 = Monday
  urgency: { yellow: 7, orange: 3, red: 1 }, // days remaining at-or-below which a level begins
  forgotten: { attention: 7, forgotten: 14, stale: 30 },
  unusedFootageDays: 3,
  shortOpportunityDays: 0, // days after streaming/publishing before nagging about short-form
  defaultPlatforms: ['youtube'],
  enabledTypes: CC.PROJECT_TYPES.map((t) => t.key),
  checklists: CC.DEFAULT_CHECKLISTS,
  savedViews: [],
  widgetOnTop: false, // Focus Widget overlay mode (pinned above other programs by the Creator HQ helper)
  widgetOpacity: 100, // Focus Widget opacity in percent (applied by the Creator HQ helper)
  radarCollapsed: false,
  showReleasesOnCalendar: true,
};

CC.byKey = (list, key) => list.find((x) => x.key === key);
CC.typeInfo = (key) => CC.byKey(CC.PROJECT_TYPES, key) || CC.byKey(CC.PROJECT_TYPES, 'other');
CC.platformInfo = (key) => CC.byKey(CC.PLATFORMS, key) || { key, label: key, icon: '🌐' };

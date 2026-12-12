// Business rules. Pure functions over CC.store data – no DOM here.
CC.logic = (() => {
  const D = CC.dates;
  const S = () => CC.settings();
  const all = (c) => CC.store.all(c);
  // Cache a derived computation until data (or the calendar day) changes.
  const memo = (fn) => {
    let value, stamp;
    return () => {
      const s = CC.store.version + "|" + D.today();
      if (s !== stamp) { value = fn(); stamp = s; }
      return value;
    };
  };

  // ---- Lifecycle helpers ----------------------------------------------------------------------------------
  const family = (p) => CC.typeInfo(p.type).family;
  const isShortForm = (p) => family(p) === 'shortform';
  const isProjectDone = (p) => p.archived || p.cancelled || CC.atLeast(p, 'published');
  const isProjectActive = (p) => !p.archived && !p.cancelled && p.status !== 'complete';
  const activeProjects = () => all('projects').filter(isProjectActive);
  const stageDate = (p, stage) => (p.stageHistory && p.stageHistory[stage]) || null;

  // A project's effective due date: hard deadline, else target date, else its scheduled date.
  const projectDue = (p) => p.deadline || p.targetDate || p.scheduledDate || null;

  // ---- Deadline urgency engine (§5) -----------------------------------------------------------------------
  const urgencyLevel = (dueKey, done) => {
    if (done) return 'done';
    if (!dueKey) return 'none';
    const n = D.daysUntil(dueKey);
    const t = S().urgency;
    if (n < 0) return 'overdue';
    if (n <= t.red) return 'red';
    if (n <= t.orange) return 'orange';
    if (n <= t.yellow) return 'yellow';
    return 'green';
  };
  const urgencyLabel = (dueKey, level) => {
    if (level === 'done' || level === 'none' || !dueKey) return CC.URGENCY[level].label;
    const n = D.daysUntil(dueKey);
    if (n < 0) return `${-n} day${n === -1 ? '' : 's'} overdue`;
    if (n === 0) return 'Due today';
    if (n === 1) return 'Due tomorrow';
    return `${n} days left`;
  };

  // Normalised "deadline item" so projects, tasks and ideas share one urgency pipeline.
  const deadlineItems = () => {
    const out = [];
    activeProjects().forEach((p) => {
      const due = projectDue(p);
      out.push({ coll: 'projects', id: p.id, title: p.title, due, done: isProjectDone(p), importance: p.importance || 'medium', rec: p, icon: CC.typeInfo(p.type).icon });
    });
    all('tasks').filter((t) => !t.archived).forEach((t) => {
      out.push({ coll: 'tasks', id: t.id, title: t.title, due: t.dueDate, done: !!t.done, importance: t.importance || 'medium', rec: t, icon: (CC.byKey(CC.TASK_KINDS, t.kind) || CC.TASK_KINDS[5]).icon });
    });
    all('ideas').filter((i) => !i.archived && !i.convertedTo).forEach((i) => {
      out.push({ coll: 'ideas', id: i.id, title: i.title, due: i.deadline || i.targetDate, done: false, importance: i.importance || 'medium', rec: i, icon: '💡' });
    });
    return out.map((it) => ({ ...it, level: urgencyLevel(it.due, it.done) }));
  };

  // ---- Eisenhower matrix (§6) -----------------------------------------------------------------------------
  const autoUrgent = (level) => level === 'overdue' || level === 'red' || level === 'orange';
  const quadrantOf = (item) => {
    const ov = item.rec.urgencyOverride; // 'urgent' | 'not_urgent' | undefined (manual drag override)
    const urgent = ov ? ov === 'urgent' : autoUrgent(item.level);
    const important = CC.isImportant(item.importance);
    return urgent && important ? 'do' : !urgent && important ? 'plan' : urgent ? 'delegate' : 'later';
  };

  // ---- Game content tracking (§9) -------------------------------------------------------------------------
  const gameProjects = (gameId) => all('projects').filter((p) => p.gameId === gameId && !p.cancelled);
  const gameDerivedFlags = (gameId) => {
    const ps = gameProjects(gameId);
    const streams = ps.filter((p) => p.type === 'stream');
    const longs = ps.filter((p) => family(p) === 'long');
    const shorts = ps.filter(isShortForm);
    const some = (list, stage) => list.some((p) => CC.atLeast(p, stage));
    return {
      streamPlanned: streams.length > 0,
      streamed: some(streams, 'published'),
      recordingPlanned: longs.length > 0 || all('tasks').some((t) => t.gameId === gameId && t.kind === 'recording'),
      recorded: some(longs, 'recorded'),
      longPlanned: longs.length > 0,
      longCreated: some(longs, 'edited'),
      editingStarted: some(longs, 'editing'),
      edited: some(longs, 'edited'),
      thumbnailCreated: [...streams, ...longs].some((p) => p.thumbnailStatus === 'done'),
      scheduled: some(longs, 'scheduled'),
      published: some(longs, 'published'),
      shortPlanned: shorts.length > 0,
      shortCreated: some(shorts, 'edited'),
      shortPosted: some(shorts, 'published'),
      clipsCreated: some(shorts, 'edited'),
    };
  };
  const gameFlags = (game) => {
    const d = gameDerivedFlags(game.id);
    const out = {};
    CC.GAME_FLAGS.forEach((f) => (out[f.key] = { value: !!(d[f.key] || (game.flags && game.flags[f.key])), auto: !!d[f.key] }));
    return out;
  };
  // Steps still missing for a game that already has content activity. Used to keep it "unfinished".
  const gameMissingSteps = (game) => {
    const f = gameFlags(game);
    const missing = [];
    const hasFootage = f.streamed.value || f.recorded.value;
    if (f.recorded.value && !f.edited.value) missing.push('Edit');
    if ((f.longPlanned.value || f.recorded.value) && !f.thumbnailCreated.value) missing.push('Thumbnail');
    if (hasFootage && !f.shortPosted.value && !f.shortCreated.value && !game.shortSkipped) missing.push('Short');
    if (f.edited.value && !f.published.value) missing.push('Publish');
    return missing;
  };
  const gameLastActivity = (game) => {
    const stamps = [game.updatedAt, ...gameProjects(game.id).map((p) => p.updatedAt)].filter(Boolean).sort();
    return stamps[stamps.length - 1] || game.createdAt;
  };

  // ---- Short-form tracker (§13) ---------------------------------------------------------------------------
  const shortChildren = (parentId) => all('projects').filter((p) => p.parentId === parentId && isShortForm(p) && !p.cancelled);
  const slotsOf = (child) => {
    if (child.type === 'tiktok') return ['tiktok'];
    if (child.type === 'reel') return ['reel'];
    if (child.type === 'clip') return ['clip'];
    const slots = (child.platforms || []).map((pl) => ({ youtube: 'yt_short', tiktok: 'tiktok', instagram: 'reel' }[pl] || 'clip'));
    return slots.length ? [...new Set(slots)] : ['yt_short'];
  };
  const statusRank = (k) => CC.SHORT_STATUS.findIndex((s) => s.key === k);
  // Has the parent gone out (streamed / published)? Only then is missing short-form worth flagging —
  // nagging about Shorts while a video is still being edited would just be noise.
  const parentHasFootage = (p) => CC.atLeast(p, 'published');
  const shortStatusFor = (parent) => {
    const children = shortChildren(parent.id);
    const slots = {};
    CC.SHORT_SLOTS.forEach((s) => {
      const forSlot = children.filter((c) => slotsOf(c).includes(s.key)).map((c) => CC.STAGE_TO_SHORT_STATUS[c.status]);
      const manual = parent.shortSlots && parent.shortSlots[s.key];
      if (forSlot.length) slots[s.key] = forSlot.sort((a, b) => statusRank(b) - statusRank(a))[0];
      else if (manual) slots[s.key] = manual;
      else if (parent.shortSkipped) slots[s.key] = 'skipped';
      else slots[s.key] = parentHasFootage(parent) ? 'opportunity' : 'not_planned';
    });
    let overall;
    if (children.length) overall = children.map((c) => CC.STAGE_TO_SHORT_STATUS[c.status]).sort((a, b) => statusRank(b) - statusRank(a))[0];
    else if (parent.shortSkipped) overall = 'skipped';
    else overall = parentHasFootage(parent) ? 'opportunity' : 'not_planned';
    return { overall, slots, children };
  };
  const shortParents = () => all('projects').filter((p) => (p.type === 'stream' || family(p) === 'long') && !p.cancelled);

  // ---- Forgotten projects (§15) ---------------------------------------------------------------------------
  const forgottenSeverity = (days) => {
    const t = S().forgotten;
    if (days >= t.stale) return { key: 'stale', label: 'Stale Project', tone: 'overdue' };
    if (days >= t.forgotten) return { key: 'forgotten', label: 'Forgotten', tone: 'red' };
    if (days >= t.attention) return { key: 'attention', label: 'Needs Attention', tone: 'orange' };
    return null;
  };
  const isForgottenCandidate = (p) => {
    if (!isProjectActive(p) || CC.atLeast(p, 'published')) return false;
    // Untouched ideas without a deadline are just ideas, not abandoned work.
    if (p.status === 'idea' && !p.deadline && !p.targetDate) return false;
    // Scheduled and waiting for its date is not forgotten.
    if (p.status === 'scheduled' && p.scheduledDate && p.scheduledDate >= D.today()) return false;
    return true;
  };
  const missingSteps = (p) => {
    const m = [];
    if (p.type === 'stream') {
      if (p.thumbnailStatus !== 'done' && p.thumbnailStatus !== 'not_needed') m.push('Thumbnail');
      if (!p.scheduledDate) m.push('Date');
      if (CC.atLeast(p, 'published') && shortStatusFor(p).overall === 'opportunity') m.push('Short');
      return m;
    }
    if (isShortForm(p)) {
      if (!CC.atLeast(p, 'edited')) m.push('Edit');
      if (!CC.atLeast(p, 'published')) m.push('Post');
      return m;
    }
    if (!CC.atLeast(p, 'recorded')) m.push('Record');
    if (!CC.atLeast(p, 'edited')) m.push('Edit');
    if (p.thumbnailStatus !== 'done' && p.thumbnailStatus !== 'not_needed') m.push('Thumbnail');
    if (family(p) === 'long' && shortStatusFor(p).overall === 'opportunity') m.push('Short');
    if (!CC.atLeast(p, 'published')) m.push('Publish');
    return m;
  };
  const forgottenProjects = memo(() => {
    const out = [];
    all('projects').filter(isForgottenCandidate).forEach((p) => {
      const days = D.daysSince(p.updatedAt);
      const sev = forgottenSeverity(days);
      if (sev) out.push({ coll: 'projects', rec: p, days, sev, missing: missingSteps(p) });
    });
    // Ideas with a deadline that nobody has touched also count (§17).
    all('ideas').filter((i) => !i.archived && !i.convertedTo && (i.deadline || i.targetDate)).forEach((i) => {
      const days = D.daysSince(i.updatedAt);
      const sev = forgottenSeverity(days);
      if (sev) out.push({ coll: 'ideas', rec: i, days, sev, missing: ['Turn into project'] });
    });
    return out.sort((a, b) => b.days - a.days);
  });

  // ---- Alerts: Content Radar + notifications (§4, §14, §16, §23) -------------------------------------------
  const alertState = (key) => CC.store.get('alerts', key);
  const isSuppressed = (key) => {
    const st = alertState(key);
    if (!st) return false;
    if (st.dismissed) return true;
    return !!st.snoozedUntil && st.snoozedUntil > D.today();
  };

  const computeAlerts = memo(() => {
    const s = S();
    const out = [];
    const add = (a) => { if (!isSuppressed(a.key)) out.push(a); };
    const gameName = (id) => (CC.store.get('games', id) || {}).title;

    // Urgent & overdue (projects, tasks, ideas)
    deadlineItems().forEach((it) => {
      if (it.done || !it.due) return;
      const sub = it.coll === 'projects' ? [CC.typeInfo(it.rec.type).short || CC.typeInfo(it.rec.type).label, gameName(it.rec.gameId)].filter(Boolean).join(' · ') : it.coll === 'tasks' ? 'Task' : 'Idea';
      if (it.level === 'overdue') {
        add({ key: `overdue:${it.id}:${it.due}`, section: 'overdue', kind: 'overdue', tone: 'overdue', icon: it.icon, title: it.title, detail: `${urgencyLabel(it.due, 'overdue')} · ${sub}`, ref: { coll: it.coll, id: it.id }, actions: it.coll === 'tasks' ? ['completeTask', 'changeDeadline'] : ['changeDeadline'], sort: D.daysUntil(it.due) });
      } else if (it.level === 'red' || it.level === 'orange') {
        add({ key: `urgent:${it.id}:${it.due}`, section: 'urgent', kind: 'urgent', tone: it.level, icon: it.icon, title: it.title, detail: `${urgencyLabel(it.due, it.level)} · ${sub}`, ref: { coll: it.coll, id: it.id }, actions: it.coll === 'tasks' ? ['completeTask'] : [], sort: D.daysUntil(it.due) });
      }
    });

    // Forgotten
    forgottenProjects().forEach((f) => {
      add({ key: `forgotten:${f.rec.id}:${f.sev.key}`, section: 'forgotten', kind: 'forgotten', tone: f.sev.tone, icon: '🕸️', title: f.rec.title, detail: `${f.sev.label} · last touched ${D.agoLabel(f.days)}`, ref: { coll: f.coll, id: f.rec.id }, actions: f.coll === 'projects' ? ['resume'] : ['ideaToProject'], sort: -f.days });
    });

    // Missing content
    const shortDays = s.shortOpportunityDays;
    shortParents().filter((p) => !p.archived).forEach((p) => {
      const st = shortStatusFor(p);
      if (st.overall !== 'opportunity') return;
      const when = p.type === 'stream' ? stageDate(p, 'published') : stageDate(p, 'published') || stageDate(p, 'recorded');
      const days = D.daysSince(when || p.updatedAt);
      if (days < shortDays) return;
      const verb = p.type === 'stream' ? 'Streamed' : CC.atLeast(p, 'published') ? 'Published' : 'Recorded';
      add({ key: `short:${p.id}`, section: 'missing', kind: 'short', tone: 'yellow', icon: '⚡', label: 'SHORT OPPORTUNITY', title: p.title, detail: `${verb} ${D.agoLabel(days)} · no short-form content yet`, ref: { coll: 'projects', id: p.id }, actions: ['createShort', 'skipShort'], sort: -days });
    });
    all('games').filter((g) => !g.archived).forEach((g) => {
      const flags = gameFlags(g);
      const ps = gameProjects(g.id);
      const hasShort = ps.some(isShortForm);
      // Manually marked streamed with no stream project to hang a Short from
      if (g.flags && g.flags.streamed && !flags.streamed.auto && !hasShort && !g.shortSkipped) {
        const days = D.daysSince((g.flagDates && g.flagDates.streamed) || g.updatedAt);
        if (days >= shortDays) add({ key: `short-game:${g.id}`, section: 'missing', kind: 'short', tone: 'yellow', icon: '⚡', label: 'SHORT OPPORTUNITY', title: g.title, detail: `Streamed ${D.agoLabel(days)} · no short-form content yet`, ref: { coll: 'games', id: g.id }, actions: ['createShortForGame', 'skipShortGame'], sort: -days });
      }
      // Manually marked recorded with no long-form project → unused footage (Scenario E)
      if (g.flags && g.flags.recorded && !ps.some((p) => family(p) === 'long')) {
        const days = D.daysSince((g.flagDates && g.flagDates.recorded) || g.updatedAt);
        if (days >= s.unusedFootageDays) add({ key: `unused-game:${g.id}`, section: 'missing', kind: 'unused', tone: 'orange', icon: '🎞️', label: 'UNUSED FOOTAGE', title: g.title, detail: `Recorded ${D.agoLabel(days)} · no edit project`, ref: { coll: 'games', id: g.id }, actions: ['createVideoForGame'], sort: -days });
      }
      // Finished the game but no content at all
      if (g.gameplayStatus === 'finished' && !ps.length && !flags.streamed.value && !flags.recorded.value) {
        add({ key: `content-opp:${g.id}`, section: 'missing', kind: 'contentOpp', tone: 'yellow', icon: '🎮', label: 'CONTENT OPPORTUNITY', title: g.title, detail: 'Finished playing · no content created', ref: { coll: 'games', id: g.id }, actions: ['createVideoForGame'], sort: 0 });
      }
    });
    activeProjects().forEach((p) => {
      const sinceStage = (st) => D.daysSince(stageDate(p, st) || p.updatedAt);
      if (p.status === 'recorded' && family(p) !== 'shortform') {
        const days = sinceStage('recorded');
        if (days >= s.unusedFootageDays) add({ key: `unused:${p.id}`, section: 'missing', kind: 'unused', tone: 'orange', icon: '🎞️', label: 'UNUSED FOOTAGE', title: p.title, detail: `Recorded ${D.agoLabel(days)} · editing not started`, ref: { coll: 'projects', id: p.id }, actions: ['startEditing'], sort: -days });
      }
      if (p.status === 'recorded' && isShortForm(p)) {
        const days = sinceStage('recorded');
        if (days >= s.unusedFootageDays) add({ key: `clip:${p.id}`, section: 'missing', kind: 'unused', tone: 'orange', icon: '✂️', label: 'CLIP NEVER EDITED', title: p.title, detail: `Clip selected ${D.agoLabel(days)}`, ref: { coll: 'projects', id: p.id }, actions: ['startEditing'], sort: -days });
      }
      if ((p.status === 'edited' || p.status === 'ready') && !p.scheduledDate) {
        const days = sinceStage(p.status);
        if (days >= s.unusedFootageDays) add({ key: `unscheduled:${p.id}`, section: 'missing', kind: 'unused', tone: 'orange', icon: '📼', label: 'FINISHED EDIT NOT SCHEDULED', title: p.title, detail: `Edited ${D.agoLabel(days)} · not scheduled`, ref: { coll: 'projects', id: p.id }, actions: ['schedule'], sort: -days });
      }
      if (p.type === 'stream' || family(p) === 'long') {
        const n = p.scheduledDate ? D.daysUntil(p.scheduledDate) : null;
        if (n !== null && n >= 0 && n <= 7 && !CC.atLeast(p, 'published')) {
          const when = D.relative(p.scheduledDate).toLowerCase();
          if (p.thumbnailStatus !== 'done' && p.thumbnailStatus !== 'not_needed') {
            add({ key: `thumb:${p.id}`, section: 'opportunity', kind: 'thumb', tone: n <= 1 ? 'red' : 'yellow', icon: '🖼️', label: 'NO THUMBNAIL', title: p.title, detail: `${p.type === 'stream' ? 'Stream' : 'Upload'} ${when} · thumbnail still missing`, ref: { coll: 'projects', id: p.id }, actions: ['thumbDone'], sort: n });
          }
          if (family(p) === 'long' && !p.titleFinal) {
            add({ key: `title:${p.id}`, section: 'opportunity', kind: 'title', tone: 'yellow', icon: '🏷️', label: 'NO FINAL TITLE', title: p.title, detail: `Upload ${when} · title not finalized`, ref: { coll: 'projects', id: p.id }, actions: ['titleDone'], sort: n });
          }
        }
      }
    });
    // Promotion opportunity: published long-form with no social post
    all('projects').filter((p) => family(p) === 'long' && CC.atLeast(p, 'published') && !p.cancelled && !p.promoSkipped).forEach((p) => {
      const hasPost = all('projects').some((c) => c.parentId === p.id && c.type === 'post');
      if (!hasPost) {
        const days = D.daysSince(stageDate(p, 'published') || p.updatedAt);
        if (days <= 30) add({ key: `promo:${p.id}`, section: 'missing', kind: 'promo', tone: 'yellow', icon: '📣', label: 'PROMOTION OPPORTUNITY', title: p.title, detail: `Published ${D.agoLabel(days)} · no promo post`, ref: { coll: 'projects', id: p.id }, actions: ['createPost', 'skipPromo'], sort: -days });
      }
    });

    // Upcoming opportunities: releases
    all('releases').filter((r) => !r.ignored && !['skip', 'low'].includes(r.interest)).forEach((r) => {
      const n = D.daysUntil(r.releaseDate);
      const kind = (CC.byKey(CC.RELEASE_KINDS, r.kind) || CC.RELEASE_KINDS[0]).label;
      if (n === 0 || n === 1) {
        add({ key: `release:${r.id}:${r.releaseDate}`, section: 'opportunity', kind: 'release', tone: 'blue', icon: '🚀', label: n === 0 ? 'RELEASES TODAY' : 'RELEASES TOMORROW', title: r.title, detail: `${kind}${r.platform ? ' · ' + r.platform : ''}`, ref: { coll: 'releases', id: r.id }, actions: ['scheduleStreamFromRelease'], sort: n });
      } else if (n > 1 && n <= 7 && r.kind !== 'full') {
        add({ key: `release:${r.id}:${r.releaseDate}`, section: 'opportunity', kind: 'release', tone: 'blue', icon: '🧪', label: `${kind.toUpperCase()} THIS WEEK`, title: r.title, detail: D.relative(r.releaseDate), ref: { coll: 'releases', id: r.id }, actions: ['scheduleStreamFromRelease'], sort: n });
      }
    });

    return out.sort((a, b) => a.sort - b.sort);
  });

  // ---- Dashboard counts (§3) ------------------------------------------------------------------------------
  // "This week" on dashboards is a rolling 7 days from today, so it is still useful late in a calendar week.
  const weekRange = () => [D.today(), D.addDays(D.today(), 6)];

  // ---- Today's Focus (§3) — shared by the Command Center and the pop-out Focus Widget ----------------------
  // Tasks due today/overdue (plus ones finished today, so checking off doesn't make them vanish), and active
  // projects scheduled today or due today/overdue. Overdue first, then by time.
  const todayFocus = () => {
    const today = D.today();
    const out = [];
    all('tasks').filter((t) => !t.archived && t.dueDate && (t.dueDate <= today) && (!t.done || D.toKey(new Date(t.doneAt || 0)) === today)).forEach((t) => out.push({ kind: 'task', rec: t, time: t.dueTime, overdue: t.dueDate < today }));
    activeProjects().filter((p) => !isProjectDone(p)).forEach((p) => {
      const due = projectDue(p);
      if (p.scheduledDate === today || (due && due <= today)) out.push({ kind: 'project', rec: p, time: p.scheduledDate === today ? p.scheduledTime : null, overdue: due < today });
    });
    return out.sort((a, b) => (b.overdue - a.overdue) || ((a.time || '99') < (b.time || '99') ? -1 : 1));
  };
  // The action word shown before a project in Today's Focus ("Edit", "Stream at 7 PM"…).
  const focusVerb = (p) => {
    const next = (p.type === 'stream' ? CC.NEXT_STAGE_STREAM : CC.NEXT_STAGE)[p.status];
    if (p.type === 'stream') return p.scheduledDate === D.today() ? `Stream${p.scheduledTime ? ' at ' + D.fmtTime(p.scheduledTime) : ' today'}` : 'Stream';
    return { idea: 'Plan', planning: 'Plan', ready_to_record: 'Record', recorded: 'Edit', editing: 'Edit', edited: 'Finish thumbnail', thumbnail: 'Finish thumbnail', ready: 'Schedule', scheduled: 'Upload / publish' }[p.status] || CC.stageLabel(next, p.type);
  };

  // ---- Work shifts (events with kind 'work') ---------------------------------------------------------------
  // Hours come from start → end minus the break; an end earlier than the start is an overnight shift.
  // Without both times, the manually typed `hours` is used. Returns null when nothing is known.
  const toMin = (t) => { const [hh, mm] = String(t).split(':').map(Number); return hh * 60 + (mm || 0); };
  const shiftHours = (e) => {
    if (e.time && e.endTime) {
      let mins = toMin(e.endTime) - toMin(e.time);
      if (mins <= 0) mins += 24 * 60;
      mins -= Math.max(0, Number(e.breakMins) || 0);
      return Math.max(0, Math.round(mins / 6) / 10);
    }
    const n = parseFloat(e.hours);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const fmtHours = (n) => (n == null ? '' : `${Number.isInteger(n) ? n : n.toFixed(1).replace(/\.0$/, '')}h`);
  const workShifts = (from, to) => CC.store.all('events').filter((e) => e.kind === 'work' && D.inRange(e.date, from, to));
  const workSummary = (from, to) => {
    const shifts = workShifts(from, to);
    const days = new Set(shifts.map((e) => e.date));
    return { shifts: shifts.length, days: days.size, hours: shifts.reduce((a, e) => a + (shiftHours(e) || 0), 0), unknown: shifts.filter((e) => shiftHours(e) == null).length };
  };

  return {
    shiftHours, fmtHours, workShifts, workSummary,
    todayFocus, focusVerb,
    family, isShortForm, isProjectDone, isProjectActive, activeProjects, projectDue, stageDate,
    urgencyLevel, urgencyLabel, deadlineItems, quadrantOf, autoUrgent,
    gameProjects, gameFlags, gameDerivedFlags, gameMissingSteps, gameLastActivity,
    shortChildren, shortStatusFor, shortParents, slotsOf,
    forgottenProjects, forgottenSeverity, missingSteps,
    computeAlerts, isSuppressed, weekRange,
  };
})();

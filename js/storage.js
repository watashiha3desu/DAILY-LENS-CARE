/*
 * 画面の状態と保存先を分ける保管庫です。
 * Supabaseを読めないときは同期を失敗として扱い、別ユーザーの記録を表示しません。
 */
(function () {
  const LEGACY_KEY = 'lens-care-state-v1';
  const LEGACY_OWNER_KEY = 'lens-care-legacy-owner-v1';
  const USER_KEY_PREFIX = 'lens-care-user-v1:';
  const TABLE_NAME = 'lens_state';
  const SESSION_TABLE_NAME = 'wear_sessions';
  const DAILY_RESET_TABLE_NAME = 'wear_daily_resets';
  const DAILY_RESET_KEY_PREFIX = 'lens-care-daily-resets-v1:';

  function createDefaultState() {
    return {
      openedAt: null,
      cycleDays: 14,
      isWearing: false,
      wearStartedAt: null,
      todayWearMs: 0,
      totalWearMs: 0,
      wearDate: null,
      dailyLimitHours: 8
    };
  }

  function normalizeState(value) {
    const state = { ...createDefaultState(), ...(value || {}) };
    state.cycleDays = Number(state.cycleDays) || 14;
    state.dailyLimitHours = Number(state.dailyLimitHours) || 8;
    state.todayWearMs = Math.max(0, Number(state.todayWearMs) || 0);
    state.totalWearMs = Math.max(0, Number(state.totalWearMs) || 0);
    state.isWearing = Boolean(state.isWearing && state.wearStartedAt);
    if (!state.isWearing) state.wearStartedAt = null;
    return state;
  }

  function readLocal(key) {
    try {
      const saved = localStorage.getItem(key);
      return saved ? normalizeState(JSON.parse(saved)) : null;
    } catch (error) {
      console.warn('ブラウザー内の記録を読み込めませんでした。', error);
      return null;
    }
  }

  function writeLocal(state, key) {
    try {
      localStorage.setItem(key, JSON.stringify(state));
      return true;
    } catch (error) {
      console.warn('ブラウザー内の控えを保存できませんでした。', error);
      return false;
    }
  }

  function stateFromRow(row) {
    return normalizeState({
      openedAt: row.opened_at,
      cycleDays: row.cycle_days,
      isWearing: row.is_wearing,
      wearStartedAt: row.wear_started_at,
      todayWearMs: row.today_wear_ms,
      totalWearMs: row.total_wear_ms,
      wearDate: row.wear_date,
      dailyLimitHours: row.daily_limit_hours
    });
  }

  function rowFromState(state, userId) {
    return {
      user_id: userId,
      opened_at: state.openedAt,
      cycle_days: state.cycleDays,
      is_wearing: state.isWearing,
      wear_started_at: state.wearStartedAt,
      today_wear_ms: Math.round(state.todayWearMs),
      total_wear_ms: Math.round(state.totalWearMs),
      wear_date: state.wearDate,
      daily_limit_hours: state.dailyLimitHours,
      updated_at: new Date().toISOString()
    };
  }

  function userCacheKey(userId) {
    return `${USER_KEY_PREFIX}${userId}`;
  }

  async function saveForUser(state, user) {
    if (!window.lensSupabase || !user?.id) {
      throw new Error('Supabaseにログインしていません。');
    }

    const safeState = normalizeState(state);
    const { error } = await window.lensSupabase
      .from(TABLE_NAME)
      .upsert(rowFromState(safeState, user.id), { onConflict: 'user_id' });

    if (error) throw error;
    writeLocal(safeState, userCacheKey(user.id));
    return safeState;
  }

  async function loadForUser(user) {
    if (!window.lensSupabase || !user?.id) {
      throw new Error('Supabaseにログインしていません。');
    }

    const { data: row, error } = await window.lensSupabase
      .from(TABLE_NAME)
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) throw error;

    const legacyOwner = localStorage.getItem(LEGACY_OWNER_KEY);
    const legacyExists = localStorage.getItem(LEGACY_KEY) !== null;

    if (row) {
      const state = stateFromRow(row);
      // 以前からある全ブラウザー共通の記録を、最初にログインした人以外へ渡さない目印です。
      if (legacyExists && !legacyOwner) {
        localStorage.setItem(LEGACY_OWNER_KEY, user.id);
      }
      writeLocal(state, userCacheKey(user.id));
      return state;
    }

    // クラウドに行がない場合は、同じユーザーの控えを優先します。
    let state = readLocal(userCacheKey(user.id));
    // 最初にログインしたユーザーにだけ、旧localStorageデータの移行権を割り当てます。
    const shouldClaimLegacy = Boolean(legacyExists && !legacyOwner);
    if (!state && legacyExists && (!legacyOwner || legacyOwner === user.id)) {
      state = readLocal(LEGACY_KEY);
    }
    if (!state) state = createDefaultState();

    // 初回だけ既存のlocalStorage記録をクラウドへ移し、その後はクラウドを正本にします。
    const savedState = await saveForUser(state, user);
    if (shouldClaimLegacy) {
      localStorage.setItem(LEGACY_OWNER_KEY, user.id);
    }
    return savedState;
  }

  function saveLocal(state, user) {
    if (!user?.id) return false;
    return writeLocal(normalizeState(state), userCacheKey(user.id));
  }

  async function saveWearSession(session, user) {
    if (!window.lensSupabase || !user?.id) {
      throw new Error('Supabaseにログインしていません。');
    }

    const payload = {
      user_id: user.id,
      started_at: session.startedAt,
      ended_at: session.endedAt,
      duration_ms: Math.max(0, Math.round(session.durationMs))
    };
    // user_idとstarted_atの組み合わせでupsertし、再試行でも同じセッションを二重登録しません。
    const { error } = await window.lensSupabase
      .from(SESSION_TABLE_NAME)
      .upsert(payload, { onConflict: 'user_id,started_at' });

    if (error) throw error;
  }

  async function loadWearSessions(user, since) {
    if (!window.lensSupabase || !user?.id) {
      throw new Error('Supabaseにログインしていません。');
    }

    const { data, error } = await window.lensSupabase
      .from(SESSION_TABLE_NAME)
      .select('started_at, ended_at, duration_ms')
      .eq('user_id', user.id)
      .gte('ended_at', since)
      .order('started_at', { ascending: true });

    if (error) throw error;
    return (data || []).map((row) => ({
      startedAt: row.started_at,
      endedAt: row.ended_at,
      durationMs: Number(row.duration_ms) || 0
    }));
  }

  async function saveDailyReset(wearDate, resetAt, user) {
    if (!window.lensSupabase || !user?.id) {
      throw new Error('Supabaseにログインしていません。');
    }

    // 先に端末にも保存し、クラウド設定に問題があってもリセットを失わないようにします。
    const key = `${DAILY_RESET_KEY_PREFIX}${user.id}`;
    let localResets = [];
    try {
      localResets = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(localResets)) localResets = [];
    } catch (_) {
      localResets = [];
    }
    localResets = localResets.filter((item) => item.wearDate !== wearDate);
    localResets.push({ wearDate, resetAt });
    try {
      localStorage.setItem(key, JSON.stringify(localResets));
    } catch (error) {
      console.warn('端末内に日別リセットを保存できませんでした。', error);
    }

    const { error } = await window.lensSupabase
      .from(DAILY_RESET_TABLE_NAME)
      .upsert({
        user_id: user.id,
        wear_date: wearDate,
        reset_at: resetAt
      }, { onConflict: 'user_id,wear_date' });

    if (error) throw error;
  }

  async function loadDailyResets(user, sinceDate) {
    if (!window.lensSupabase || !user?.id) {
      throw new Error('Supabaseにログインしていません。');
    }

    const localKey = `${DAILY_RESET_KEY_PREFIX}${user.id}`;
    let localResets = [];
    try {
      localResets = JSON.parse(localStorage.getItem(localKey) || '[]');
      if (!Array.isArray(localResets)) localResets = [];
    } catch (_) {
      localResets = [];
    }

    const { data, error } = await window.lensSupabase
      .from(DAILY_RESET_TABLE_NAME)
      .select('wear_date, reset_at')
      .eq('user_id', user.id)
      .gte('wear_date', sinceDate);

    if (error) {
      console.warn('クラウドの日別リセットを読み込めません。端末内の記録を使います。', error);
      return localResets.filter((item) => item.wearDate >= sinceDate);
    }
    const merged = new Map(localResets.map((item) => [item.wearDate, item]));
    (data || []).forEach((row) => merged.set(row.wear_date, {
      wearDate: row.wear_date,
      resetAt: row.reset_at
    }));
    return [...merged.values()].filter((item) => item.wearDate >= sinceDate);
  }

  window.LensStorage = {
    createDefaultState,
    loadForUser,
    saveForUser,
    saveLocal,
    saveWearSession,
    loadWearSessions,
    saveDailyReset,
    loadDailyResets
  };
})();

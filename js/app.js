(function () {
  let state = window.LensStorage.createDefaultState();
  let activeUser = null;
  let stateReady = false;
  let loadingUserId = null;
  let loadToken = 0;
  let wearSessions = [];
  let wearDailyResets = [];
  let wearHistoryError = null;
  let confirmationResolver = null;
  const $ = (id) => document.getElementById(id);
  const elements = {
    today: $('today-label'), statusCard: document.querySelector('.status-card'),
    statusHeading: $('status-heading'), statusDetail: $('status-detail'),
    toggle: $('toggle-wear'), alerts: $('alerts'), remaining: $('remaining-time'),
    expiry: $('expiry-date'), opened: $('opened-date'), wearTime: $('wear-time'),
    wearLimitCopy: $('wear-limit-copy'), progress: $('wear-progress'),
    openedInput: $('opened-at-input'), cycleInput: $('cycle-days-input'),
    limitInput: $('wear-limit-input'), chart: $('wear-chart'),
    chartMessage: $('wear-chart-message')
  };

  // 日付入力欄で使う「YYYY-MM-DDTHH:mm」形式に変換します（端末の現地時刻）。
  function toLocalInputValue(date) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function startOfToday() {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
  }

  function dateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  // 日付が変わったら「本日の累積」を新しい日に引き継がないようにします。
  function rollToToday() {
    const today = dateKey(new Date());
    // 装着中は日付が変わっても表示を維持し、取り外した時点で新しい日に切り替えます。
    if (state.wearDate !== today && !state.isWearing) {
      state.todayWearMs = 0;
      state.wearDate = today;
    }
  }

  function currentWearMs() {
    let activeMs = 0;
    if (state.isWearing && state.wearStartedAt) {
      const started = new Date(state.wearStartedAt).getTime();
      // 日をまたいで装着中の間は、取り外すまで連続時間を表示し続けます。
      activeMs = Math.max(0, Date.now() - started);
    }
    return state.todayWearMs + activeMs;
  }

  function formatDuration(ms) {
    const seconds = Math.floor(Math.max(0, ms) / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return `${hours}時間 ${minutes % 60}分 ${seconds % 60}秒`;
  }

  function chartStartDate() {
    const start = startOfToday();
    start.setDate(start.getDate() - 6);
    return start;
  }

  function formatChartDuration(ms) {
    const minutes = Math.floor(Math.max(0, ms) / 60000);
    const hours = Math.floor(minutes / 60);
    if (hours) return `${hours}時間${minutes % 60 ? ` ${minutes % 60}分` : ''}`;
    if (minutes) return `${minutes}分`;
    return ms > 0 ? '1分未満' : '0分';
  }

  function renderWearChart(now = new Date()) {
    const start = chartStartDate();
    const dates = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      return day;
    });
    const totals = new Map(dates.map((day) => [dateKey(day), 0]));
    const resetTimes = new Map(wearDailyResets.map((reset) => [
      reset.wearDate,
      new Date(reset.resetAt).getTime()
    ]));
    const activeStartMs = state.isWearing && state.wearStartedAt
      ? new Date(state.wearStartedAt).getTime() : null;
    // 保存処理が途中で失敗しても、進行中セッションと同じ履歴行を二重計上しません。
    const sessions = wearSessions.filter((session) =>
      activeStartMs === null || new Date(session.startedAt).getTime() !== activeStartMs
    );
    if (state.isWearing && state.wearStartedAt) {
      sessions.push({ startedAt: state.wearStartedAt, endedAt: now.toISOString() });
    }

    for (const session of sessions) {
      const originalStart = new Date(session.startedAt).getTime();
      const end = new Date(session.endedAt).getTime();
      if (!Number.isFinite(originalStart) || !Number.isFinite(end) || end <= originalStart) continue;

      let cursor = Math.max(originalStart, start.getTime());
      while (cursor < end) {
        const cursorDate = new Date(cursor);
        const nextMidnight = new Date(cursorDate);
        nextMidnight.setHours(24, 0, 0, 0);
        const segmentEnd = Math.min(end, nextMidnight.getTime());
        const key = dateKey(cursorDate);
        const visibleStart = Math.max(cursor, resetTimes.get(key) || 0);
        if (totals.has(key) && segmentEnd > visibleStart) {
          totals.set(key, totals.get(key) + segmentEnd - visibleStart);
        }
        cursor = segmentEnd;
      }
    }

    elements.chart.replaceChildren();
    const maxMs = Math.max(8 * 60 * 60 * 1000, ...totals.values());
    const today = dateKey(now);
    for (const day of dates) {
      const key = dateKey(day);
      const ms = totals.get(key);
      const column = document.createElement('div');
      column.className = 'chart-column';
      column.setAttribute('role', 'listitem');
      column.setAttribute('aria-label', `${day.getMonth() + 1}月${day.getDate()}日：${formatChartDuration(ms)}`);

      const value = document.createElement('span');
      value.className = 'chart-value';
      value.textContent = formatChartDuration(ms);

      const track = document.createElement('div');
      track.className = 'chart-track';
      track.setAttribute('aria-hidden', 'true');
      const bar = document.createElement('span');
      bar.className = `chart-bar${key === today ? ' is-today' : ''}`;
      bar.style.height = `${ms > 0 ? Math.max(3, Math.min(100, ms / maxMs * 100)) : 0}%`;
      track.append(bar);

      const label = document.createElement('span');
      label.className = 'chart-date';
      label.textContent = `${day.getMonth() + 1}/${day.getDate()}`;
      column.append(value, track, label);
      elements.chart.append(column);
    }

    if (wearHistoryError) {
      elements.chartMessage.textContent = '着用履歴を読み込めません。Supabaseで wear_sessions と wear_daily_resets のテーブルおよびRLSを設定してください。';
      elements.chartMessage.classList.add('is-error');
    } else {
      elements.chartMessage.textContent = '装着セッションを日付ごとに集計しています。';
      elements.chartMessage.classList.remove('is-error');
    }
  }

  async function refreshWearSessions(user) {
    try {
      const chartStart = chartStartDate();
      const [sessions, resets] = await Promise.all([
        window.LensStorage.loadWearSessions(user, chartStart.toISOString()),
        window.LensStorage.loadDailyResets(user, dateKey(chartStart))
      ]);
      wearSessions = sessions;
      wearDailyResets = resets;
      wearHistoryError = null;
    } catch (error) {
      console.error('着用履歴を読み込めませんでした。', error);
      wearSessions = [];
      wearDailyResets = [];
      wearHistoryError = error;
    }
    renderWearChart();
  }

  function showFeedback(message, isError = false) {
    const feedback = $('settings-feedback');
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
  }

  function requestConfirmation(message) {
    $('confirm-message').textContent = message;
    return new Promise((resolve) => {
      confirmationResolver = resolve;
      $('confirm-dialog').hidden = false;
      $('confirm-yes').focus();
    });
  }

  function finishConfirmation(answer) {
    const dialog = $('confirm-dialog');
    const resolve = confirmationResolver;
    confirmationResolver = null;
    dialog.hidden = true;
    if (resolve) resolve(answer);
  }

  function formatDate(date) {
    return new Intl.DateTimeFormat('ja-JP', {
      year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
  }

  function expiryDate() {
    if (!state.openedAt) return null;
    // 開封日時として選択された時刻を基準に、交換周期分の時間を加算します。
    // 保存した時点の現在時刻は期限の計算に使いません。
    const openedAtMs = new Date(state.openedAt).getTime();
    const cycleMs = Number(state.cycleDays) * 24 * 60 * 60 * 1000;
    return new Date(openedAtMs + cycleMs);
  }

  function addAlert(level, title, message) {
    const item = document.createElement('div');
    item.className = `alert alert-${level}`;
    const icon = document.createElement('span');
    icon.className = 'alert-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = level === 'danger' ? '!' : '△';
    const copy = document.createElement('div');
    const heading = document.createElement('strong');
    heading.textContent = title;
    copy.append(heading, document.createTextNode(message));
    item.append(icon, copy);
    elements.alerts.append(item);
  }

  function renderAlerts(now, wornMs) {
    elements.alerts.replaceChildren();
    const expiry = expiryDate();
    if (expiry) {
      const remainingMs = expiry.getTime() - now.getTime();
      if (remainingMs <= 0) {
        addAlert('danger', '交換期限を過ぎています', '新しいレンズへの交換を確認してください。');
      } else if (remainingMs <= 2 * 24 * 60 * 60 * 1000) {
        addAlert('warning', '交換期限が近づいています', `交換期限まで${formatRemaining(remainingMs)}です。`);
      }
    }

    const limitMs = Number(state.dailyLimitHours) * 60 * 60 * 1000;
    if (wornMs >= limitMs) {
      addAlert('danger', '本日の着用上限に達しました', '設定した上限を超えています。眼科医・製品説明書の指示に従ってください。');
    } else if (limitMs - wornMs <= 60 * 60 * 1000) {
      addAlert('warning', '着用上限が近づいています', `設定した上限まで${formatRemaining(limitMs - wornMs)}です。`);
    }
  }

  function formatRemaining(ms) {
    const minutes = Math.max(0, Math.ceil(ms / 60000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const remainder = minutes % 60;
    if (days) return `${days}日 ${hours}時間`;
    if (hours) return `${hours}時間 ${remainder}分`;
    return `${remainder}分`;
  }

  function render() {
    rollToToday();
    const now = new Date();
    const wornMs = currentWearMs();
    const limitMs = Number(state.dailyLimitHours) * 60 * 60 * 1000;
    // dateStyle と weekday は同時指定できないため、年月日を個別に指定します。
    elements.today.textContent = new Intl.DateTimeFormat('ja-JP', {
      year: 'numeric', month: 'short', day: 'numeric', weekday: 'short'
    }).format(now);

    elements.statusCard.classList.toggle('is-wearing', state.isWearing);
    elements.statusHeading.textContent = state.isWearing ? '装着中' : '取り外し中';
    elements.statusDetail.textContent = state.isWearing && state.wearStartedAt
      ? `装着開始：${formatDate(new Date(state.wearStartedAt))}`
      : '装着を開始すると、着用時間を計測します。';
    elements.toggle.textContent = state.isWearing ? '取り外して記録' : '装着を開始';

    const expiry = expiryDate();
    if (expiry) {
      const remainingMs = expiry.getTime() - now.getTime();
      elements.remaining.textContent = remainingMs <= 0 ? '期限超過' : formatRemaining(remainingMs);
      elements.expiry.textContent = `交換期限：${formatDate(expiry)}`;
      elements.opened.textContent = `開封日：${formatDate(new Date(state.openedAt))}`;
    } else {
      elements.remaining.textContent = '未記録';
      elements.expiry.textContent = '開封日を記録してください';
      elements.opened.textContent = '開封日：未記録';
    }

    elements.wearTime.textContent = formatDuration(wornMs);
    const activeTotalMs = state.isWearing && state.wearStartedAt
      ? Math.max(0, now.getTime() - new Date(state.wearStartedAt).getTime()) : 0;
    $('total-wear-time').textContent = `累積着用時間：${formatDuration(state.totalWearMs + activeTotalMs)}`;
    elements.wearLimitCopy.textContent = `上限：${Number(state.dailyLimitHours)}時間`;
    const percent = Math.min(100, Math.round(wornMs / limitMs * 100));
    elements.progress.setAttribute('aria-valuenow', String(percent));
    elements.progress.querySelector('span').style.width = `${percent}%`;
    elements.progress.classList.toggle('is-warning', percent >= 75 && percent < 100);
    elements.progress.classList.toggle('is-danger', percent >= 100);
    renderAlerts(now, wornMs);
    renderWearChart(now);
    window.LensStorage.saveLocal(state, activeUser);
  }

  async function saveToCloud(successMessage) {
    window.LensStorage.saveLocal(state, activeUser);
    try {
      await window.LensStorage.saveForUser(state, activeUser);
      showFeedback(successMessage);
    } catch (error) {
      console.error('Supabaseへの保存に失敗しました。', error);
      showFeedback('クラウドに保存できませんでした。通信状態とRLSポリシーを確認してください。', true);
    }
  }

  function populateSettings() {
    elements.cycleInput.value = state.cycleDays;
    elements.limitInput.value = state.dailyLimitHours;
    elements.openedInput.value = state.openedAt
      ? toLocalInputValue(new Date(state.openedAt)) : '';
  }

  async function handleAuthState(event) {
    const user = event.detail?.user ?? null;
    const authPanel = $('auth-panel');
    const appContent = $('app-content');

    if (!user) {
      loadToken += 1;
      activeUser = null;
      stateReady = false;
      loadingUserId = null;
      appContent.hidden = true;
      authPanel.hidden = false;
      $('auth-logout-button').hidden = true;
      return;
    }

    if (stateReady && activeUser?.id === user.id) return;
    if (loadingUserId === user.id) return;

    const thisLoad = ++loadToken;
    loadingUserId = user.id;
    activeUser = user;
    stateReady = false;
    appContent.hidden = true;
    authPanel.hidden = false;
    $('auth-feedback').textContent = 'Supabaseから記録を読み込んでいます…';
    $('auth-feedback').classList.remove('is-error');

    try {
      state = await window.LensStorage.loadForUser(user);
      if (thisLoad !== loadToken) return;
      await refreshWearSessions(user);
      if (thisLoad !== loadToken) return;
      populateSettings();
      $('account-email').textContent = user.is_anonymous ? 'ゲスト（この端末のみ）' : (user.email || 'ログイン中');
      stateReady = true;
      loadingUserId = null;
      $('auth-logout-button').hidden = true;
      authPanel.hidden = true;
      appContent.hidden = false;
      showFeedback('');
      render();
    } catch (error) {
      if (thisLoad !== loadToken) return;
      console.error('Supabaseから記録を読み込めませんでした。', error);
      loadingUserId = null;
      $('auth-feedback').textContent = `記録を読み込めませんでした：${error.message}`;
      $('auth-feedback').classList.add('is-error');
      $('auth-logout-button').hidden = false;
    }
  }

  elements.toggle.addEventListener('click', async () => {
    if (!stateReady) return;
    if (state.isWearing && state.wearStartedAt) {
      const started = new Date(state.wearStartedAt);
      const now = new Date();
      const durationMs = Math.max(0, now.getTime() - started.getTime());
      try {
        await window.LensStorage.saveWearSession({
          startedAt: started.toISOString(),
          endedAt: now.toISOString(),
          durationMs
        }, activeUser);
        await refreshWearSessions(activeUser);
      } catch (error) {
        console.error('装着セッションを保存できませんでした。', error);
        showFeedback('装着履歴を保存できませんでした。通信状態と wear_sessions の設定を確認してください。', true);
        return;
      }

      state.totalWearMs += durationMs;
      const today = dateKey(now);
      if (dateKey(started) !== today || state.wearDate !== today) {
        // 日をまたいだセッションはグラフへ日別に記録し、取り外した時点で表示を新しい日に戻します。
        state.todayWearMs = 0;
        state.wearDate = today;
      } else {
        state.todayWearMs += durationMs;
      }
      state.isWearing = false;
      state.wearStartedAt = null;
    } else {
      rollToToday();
      state.isWearing = true;
      state.wearStartedAt = new Date().toISOString();
      state.wearDate = dateKey(new Date());
    }
    render();
    await saveToCloud('着脱状態をクラウドに保存しました。');
  });

  $('save-settings').addEventListener('click', async () => {
    if (!stateReady) return;
    showFeedback('');
    const days = Number(elements.cycleInput.value);
    const hours = Number(elements.limitInput.value);
    if (!Number.isFinite(days) || days < 1 || days > 365 || !Number.isInteger(days)) {
      elements.cycleInput.setCustomValidity('交換周期は1〜365日の整数で入力してください。');
      elements.cycleInput.reportValidity();
      return;
    }
    elements.cycleInput.setCustomValidity('');
    if (!Number.isFinite(hours) || hours < 1 || hours > 24) {
      elements.limitInput.setCustomValidity('着用上限は1〜24時間で入力してください。');
      elements.limitInput.reportValidity();
      return;
    }
    elements.limitInput.setCustomValidity('');
    state.cycleDays = days;
    state.dailyLimitHours = hours;
    state.openedAt = elements.openedInput.value ? new Date(elements.openedInput.value).toISOString() : null;
    render();
    await saveToCloud('設定をSupabaseに保存しました。');
  });

  $('reset-wear').addEventListener('click', async () => {
    if (!stateReady) return;
    const confirmed = await requestConfirmation('本日の着用時間と今日のグラフをリセットしますか？');
    if (!confirmed) return;

    const now = new Date();
    // 装着中に手動リセットした場合も、直前までの区間を履歴に残してから計測し直します。
    let activeSegment = null;
    if (state.isWearing && state.wearStartedAt) {
      const started = new Date(state.wearStartedAt);
      const durationMs = Math.max(0, now.getTime() - started.getTime());
      activeSegment = { startedAt: started.toISOString(), endedAt: now.toISOString(), durationMs };
    }

    // 先に画面とこの端末の記録を更新します。クラウド通信に失敗しても、ボタン操作が無反応に見えないようにします。
    const reset = { wearDate: dateKey(now), resetAt: now.toISOString() };
    wearDailyResets = [...wearDailyResets.filter((item) => item.wearDate !== reset.wearDate), reset];
    if (activeSegment) {
      state.totalWearMs += activeSegment.durationMs;
      state.wearStartedAt = now.toISOString();
      wearSessions = [...wearSessions.filter((item) => item.startedAt !== activeSegment.startedAt), activeSegment];
    }
    state.todayWearMs = 0;
    state.wearDate = reset.wearDate;
    render();

    try {
      await window.LensStorage.saveDailyReset(reset.wearDate, reset.resetAt, activeUser);
      if (activeSegment) await window.LensStorage.saveWearSession(activeSegment, activeUser);
      await window.LensStorage.saveForUser(state, activeUser);
      showFeedback('本日の着用時間と今日のグラフをリセットしました。');
    } catch (error) {
      console.error('リセットのクラウド保存に失敗しました。', error);
      window.LensStorage.saveLocal(state, activeUser);
      showFeedback('画面とこの端末ではリセットしましたが、クラウドには保存できませんでした。Supabaseで wear_daily_resets テーブルとRLSを設定し、通信を確認してください。', true);
    }
  });

  $('reset-opened').addEventListener('click', async () => {
    if (!stateReady) return;
    const confirmed = await requestConfirmation('開封日時をリセットしますか？交換期限の表示も未記録に戻ります。');
    if (!confirmed) return;
    state.openedAt = null;
    elements.openedInput.value = '';
    render();
    await saveToCloud('開封日時をリセットしてSupabaseに保存しました。');
  });

  $('confirm-yes').addEventListener('click', () => finishConfirmation(true));
  $('confirm-no').addEventListener('click', () => finishConfirmation(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('confirm-dialog').hidden) finishConfirmation(false);
  });

  window.addEventListener('lens-auth-state', handleAuthState);
  window.setInterval(render, 1000);
})();

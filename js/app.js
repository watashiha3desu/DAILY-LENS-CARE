(function () {
  let state = window.LensStorage.createDefaultState();
  let activeUser = null;
  let stateReady = false;
  let loadingUserId = null;
  let loadToken = 0;
  const $ = (id) => document.getElementById(id);
  const elements = {
    today: $('today-label'), statusCard: document.querySelector('.status-card'),
    statusHeading: $('status-heading'), statusDetail: $('status-detail'),
    toggle: $('toggle-wear'), alerts: $('alerts'), remaining: $('remaining-time'),
    expiry: $('expiry-date'), opened: $('opened-date'), wearTime: $('wear-time'),
    wearLimitCopy: $('wear-limit-copy'), progress: $('wear-progress'),
    openedInput: $('opened-at-input'), cycleInput: $('cycle-days-input'),
    limitInput: $('wear-limit-input')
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
    if (state.wearDate !== today) {
      state.todayWearMs = 0;
      state.wearDate = today;
    }
  }

  function currentWearMs() {
    let activeMs = 0;
    if (state.isWearing && state.wearStartedAt) {
      const started = new Date(state.wearStartedAt).getTime();
      // 前日から装着中でも、今日の上限判定には今日に入ってからの時間だけ加えます。
      activeMs = Math.max(0, Date.now() - Math.max(started, startOfToday().getTime()));
    }
    return state.todayWearMs + activeMs;
  }

  function formatDuration(ms) {
    const seconds = Math.floor(Math.max(0, ms) / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return `${hours}時間 ${minutes % 60}分 ${seconds % 60}秒`;
  }

  function showFeedback(message, isError = false) {
    const feedback = $('settings-feedback');
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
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
      populateSettings();
      $('account-email').textContent = user.email || 'ログイン中';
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
    rollToToday();
    if (state.isWearing && state.wearStartedAt) {
      // 日付をまたいだ装着分は、本日分と前日分に分けて計算します。
      const started = new Date(state.wearStartedAt);
      const now = new Date();
      const todayStart = startOfToday();
      const todayPart = Math.max(0, now.getTime() - Math.max(started.getTime(), todayStart.getTime()));
      state.todayWearMs += todayPart;
      state.totalWearMs += Math.max(0, now.getTime() - started.getTime());
      state.isWearing = false;
      state.wearStartedAt = null;
    } else {
      state.isWearing = true;
      state.wearStartedAt = new Date().toISOString();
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
    const now = new Date();
    // 計測中にリセットしても、それまでの時間は累積記録へ残します。
    if (state.isWearing && state.wearStartedAt) {
      state.totalWearMs += Math.max(0, now.getTime() - new Date(state.wearStartedAt).getTime());
      state.wearStartedAt = now.toISOString();
    }
    state.todayWearMs = 0;
    state.wearDate = dateKey(now);
    render();
    await saveToCloud('本日の着用時間をリセットしてSupabaseに保存しました。');
  });

  $('reset-opened').addEventListener('click', async () => {
    if (!stateReady) return;
    state.openedAt = null;
    elements.openedInput.value = '';
    render();
    await saveToCloud('開封日時をリセットしてSupabaseに保存しました。');
  });

  window.addEventListener('lens-auth-state', handleAuthState);
  window.setInterval(render, 1000);
})();

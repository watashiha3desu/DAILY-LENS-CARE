/*
 * 保存先を画面表示から切り離した小さな保管庫です。
 * 将来Supabaseを使う場合は、このAPIを同じ形で置き換えられます。
 */
(function () {
  const STORAGE_KEY = 'lens-care-state-v1';

  const defaultState = {
    openedAt: null,
    cycleDays: 14,
    isWearing: false,
    wearStartedAt: null,
    todayWearMs: 0,
    totalWearMs: 0,
    wearDate: null,
    dailyLimitHours: 8
  };

  function load() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return { ...defaultState };
      const parsed = JSON.parse(saved);
      // 古い・壊れた値があっても画面が停止しないよう、初期値と合成します。
      return { ...defaultState, ...parsed };
    } catch (error) {
      console.warn('保存データを読み込めませんでした。初期値で開始します。', error);
      return { ...defaultState };
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      console.error('データを保存できませんでした。', error);
      return false;
    }
  }

  window.LensStorage = { load, save };
})();

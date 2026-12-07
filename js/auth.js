/* Supabase Authの操作と、ログイン状態の通知を担当します。 */
(function () {
  const client = window.lensSupabase;
  const form = document.getElementById('auth-form');
  const emailInput = document.getElementById('auth-email');
  const passwordInput = document.getElementById('auth-password');
  const loginButton = document.getElementById('login-button');
  const signupButton = document.getElementById('signup-button');
  const logoutButton = document.getElementById('logout-button');
  const authLogoutButton = document.getElementById('auth-logout-button');
  const feedback = document.getElementById('auth-feedback');

  function showMessage(message, isError = false) {
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
  }

  function emitUser(user) {
    window.dispatchEvent(new CustomEvent('lens-auth-state', { detail: { user } }));
  }

  function setBusy(isBusy) {
    loginButton.disabled = isBusy;
    signupButton.disabled = isBusy;
    logoutButton.disabled = isBusy;
    authLogoutButton.disabled = isBusy;
    loginButton.textContent = isBusy ? '処理中…' : 'ログイン';
  }

  if (!client) {
    showMessage('Supabaseの接続設定がありません。接続URLとPublishable keyを設定してください。', true);
    setBusy(true);
    return;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showMessage('');
    setBusy(true);
    try {
      const { error } = await client.auth.signInWithPassword({
        email: emailInput.value.trim(),
        password: passwordInput.value
      });
      if (error) throw error;
      passwordInput.value = '';
    } catch (error) {
      showMessage(`ログインできませんでした：${error.message}`, true);
    } finally {
      setBusy(false);
    }
  });

  signupButton.addEventListener('click', async () => {
    showMessage('');
    if (!form.reportValidity()) return;
    setBusy(true);
    try {
      const redirectUrl = new URL(window.location.pathname, window.location.origin).href;
      const { data, error } = await client.auth.signUp({
        email: emailInput.value.trim(),
        password: passwordInput.value,
        options: { emailRedirectTo: redirectUrl }
      });
      if (error) throw error;

      passwordInput.value = '';
      if (data.session) {
        showMessage('アカウントを作成しました。');
      } else {
        showMessage('確認メールを送信しました。メール内のリンクを開いてからログインしてください。');
      }
    } catch (error) {
      showMessage(`新規登録できませんでした：${error.message}`, true);
    } finally {
      setBusy(false);
    }
  });

  async function signOut() {
    showMessage('');
    setBusy(true);
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      showMessage('ログアウトしました。');
    } catch (error) {
      showMessage(`ログアウトできませんでした：${error.message}`, true);
    } finally {
      setBusy(false);
    }
  }

  logoutButton.addEventListener('click', signOut);
  authLogoutButton.addEventListener('click', signOut);

  // 認証状態が変わったら画面側へ通知します。DBアクセスは画面側で行います。
  client.auth.onAuthStateChange((_event, session) => emitUser(session?.user ?? null));
  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      showMessage(`ログイン状態を確認できませんでした：${error.message}`, true);
      emitUser(null);
      return;
    }
    emitUser(data.session?.user ?? null);
  });
})();

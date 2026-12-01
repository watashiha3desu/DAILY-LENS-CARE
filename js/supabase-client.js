/*
 * Supabase接続の設定です。
 * Project URLとPublishable keyを設定すると、window.lensSupabaseから
 * Supabaseの機能を使えるようになります。
 * Secret keyはこのファイルに書かないでください。
 */
(function () {
  const supabaseUrl = 'https://qdsjskhsbnsfgasmvgkl.supabase.co';
  const supabasePublishableKey = 'sb_publishable_MuERbMK16eTDoIA7_U91sg_2SAgO_WD';

  // 接続情報が未入力でも、既存のWebページがそのまま動くようにします。
  if (
    !window.supabase ||
    supabaseUrl.startsWith('YOUR_') ||
    supabasePublishableKey.startsWith('YOUR_')
  ) {
    window.lensSupabase = null;
    console.info('Supabaseの接続情報はまだ設定されていません。');
    return;
  }

  window.lensSupabase = window.supabase.createClient(
    supabaseUrl,
    supabasePublishableKey
  );
})();

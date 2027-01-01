const url = 'https://dcdvtpmihijzbieblwfa.supabase.co';
const key = 'sb_publishable_Fb40gK9h5FiDyJSI05nH0g_TmXM8W-m';
const storageKey = 'sb-dcdvtpmihijzbieblwfa-auth-token';
let clientProvider = () => null, standaloneClient;

export function setFeedbackClient(provider) { clientProvider = provider; }

export async function feedbackToken() {
  const client = clientProvider();
  if (client) {
    const { data, error } = await client.auth.getSession();
    if (error) throw Error('Không đọc được phiên đăng nhập. Hãy đăng nhập lại.');
    return data.session?.access_token || null;
  }
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { return null; }
  if (!saved?.access_token) return null;
  if (Number(saved.expires_at) > Date.now() / 1000 + 60) return saved.access_token;
  try {
    if (!standaloneClient) {
      const sdk = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/+esm');
      standaloneClient = sdk.createClient(url, key);
    }
    const { data, error } = await standaloneClient.auth.getSession();
    if (error || !data.session) throw Error();
    return data.session.access_token;
  } catch { throw Error('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại ở trang chính.'); }
}

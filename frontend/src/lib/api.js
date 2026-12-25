import axios from 'axios';

const base = import.meta.env.VITE_API_URL || '';
export const API_URL = base;
export const http = axios.create({ baseURL: `${base}/api`, withCredentials: true, timeout: 20000 });
export const fileUrl = (path) => (path ? `${base}${path}` : '');

/** The access token lives in memory only. A page reload gets a new one from the httpOnly refresh cookie. */
const BRANCH = 'hss.branch';
const session = { token: null, onEnd: null };
export const getToken = () => session.token;
export const setToken = (t) => { session.token = t; };
export const onSessionEnd = (fn) => { session.onEnd = fn; };
export const endSession = () => session.onEnd?.();
export const getBranch = () => localStorage.getItem(BRANCH) || '';
export const setBranch = (id) => (id ? localStorage.setItem(BRANCH, id) : localStorage.removeItem(BRANCH));

http.interceptors.request.use((c) => {
  if (session.token) c.headers.Authorization = `Bearer ${session.token}`;
  if (getBranch()) c.headers['X-Branch-Id'] = getBranch();
  return c;
});

let refreshing = null;
export const refreshSession = () => {
  refreshing ||= http.post('/auth/refresh').then((r) => {
    if (!r.data.token) throw Object.assign(new Error('Not signed in'), { response: { status: 401 } });
    session.token = r.data.token;
    return r.data.user;
  }).finally(() => { refreshing = null; });
  return refreshing;
};

http.interceptors.response.use((r) => r, async (error) => {
  const { config, response } = error;
  if (response?.data?.code === 'BRANCH_DENIED' && getBranch() && !config.retriedBranch) {
    setBranch('');
    return http({ ...config, retriedBranch: true, headers: { ...config.headers, 'X-Branch-Id': undefined } });
  }
  if (response?.status === 401 && !config.retried && !/\/auth\/(login|refresh|setup|reset|forgot|logout)/.test(config.url)) {
    try {
      await refreshSession();
      return await http({ ...config, retried: true });
    } catch (e) {
      if (e.response?.status === 401) session.onEnd?.();
      throw error;
    }
  }
  throw error;
});

export const messageOf = (error) => {
  if (error?.response?.data?.message) return error.response.data.message.replace(/^[\w.]+: /, (m) => (/^[a-z]/.test(m) ? '' : m));
  if (error?.code === 'ECONNABORTED') return 'The server took too long to answer. Check the connection and try again.';
  if (error?.request) return 'Cannot reach the server. Check the connection and try again.';
  return error?.message || 'Something went wrong';
};
export const codeOf = (error) => error?.response?.data?.code;
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));

/** Download a file from an authenticated address. */
export const download = async (path, params) => {
  const r = await http.get(path, { params, responseType: 'blob', timeout: 60000 }).catch(async (e) => {
    if (e.response?.data instanceof Blob) e.response.data = JSON.parse(await e.response.data.text());
    throw e;
  });
  const name = /filename="?([^"]+)"?/.exec(r.headers['content-disposition'] || '')?.[1] || path.split('/').pop();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(r.data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

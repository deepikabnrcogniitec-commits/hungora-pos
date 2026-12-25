import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { http, messageOf } from './api';

const root = (path) => path.split('/')[1].split('?')[0];

/** Read an API address. Queries are grouped by the first part of the path, so live updates refresh whole groups. */
export const useGet = (path, params, options = {}) => useQuery({
  queryKey: [path ? root(path) : 'off', path, params || {}],
  queryFn: ({ signal }) => http.get(path, { params, signal }).then((r) => r.data),
  enabled: Boolean(path) && options.enabled !== false,
  placeholderData: keepPreviousData,
  ...options,
});

const close = { closeButtonProps: { 'aria-label': 'Dismiss' } };
export const toastError = (e) => notifications.show({ ...close, color: 'red', title: 'That did not work', message: messageOf(e), autoClose: 6000 });
export const toastOk = (message) => notifications.show({ ...close, color: 'green', message, autoClose: 2500 });

/**
 * const save = useSend({ refresh: ['menu'], success: 'Saved' });
 * save.mutate({ url: '/menu', method: 'post', data });
 */
export const useSend = ({ refresh = [], success, onSuccess, onError, quiet } = {}) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ url, method = 'post', data, params }) => http({ url, method, data, params }).then((r) => r.data),
    onSuccess: async (data, vars) => {
      await Promise.all(refresh.map((k) => qc.invalidateQueries({ queryKey: [k] })));
      const text = typeof success === 'function' ? success(data, vars) : success;
      if (text) toastOk(text);
      onSuccess?.(data, vars);
    },
    onError: (e, vars) => { if (onError?.(e, vars) !== true && !quiet) toastError(e); },
  });
};

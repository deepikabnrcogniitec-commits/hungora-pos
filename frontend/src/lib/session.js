import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);
/** can('a', 'b') is true when the signed-in user holds any of them. */
export const useCan = () => useAuth().can;

export const SettingsContext = createContext(null);
export const useSettings = () => useContext(SettingsContext);

export const LiveContext = createContext({ online: true, on: () => () => {} });
export const useLive = () => useContext(LiveContext);

export const ApprovalContext = createContext(null);
/** const approve = useApproval(); approve((approval) => send.mutateAsync({ ...data, approval })) */
export const useApproval = () => useContext(ApprovalContext);

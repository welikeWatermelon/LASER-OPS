import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { API_BASE_URL } from '@/net/apiBaseUrl';
import { createAuthApi, type UserInfo } from '@/net/authClient';
import { SessionManager, type SessionState } from '@/store/sessionManager';

type SessionContextValue = {
  /** 아직 확인 중이면 null */
  state: SessionState | null;
  manager: SessionManager;
  /** 오프라인이었다가 다시 시도할 때 */
  retry: () => void;
  /** 닉네임을 바꾼 뒤 화면에 반영 */
  setUser: (user: UserInfo) => void;
  /** [deletedUserId]가 탈퇴한 뒤: 이 기기가 아직 그 계정이면 지우고 새 게스트로 시작 */
  startOver: (deletedUserId: string) => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * 앱 전체에서 하나만 쓴다. refresh를 한 번에 하나로 모으는 건 인스턴스 안에서만 되므로,
 * 개발 중 Fast Refresh로 Provider가 다시 만들어져도 같은 인스턴스를 쓰게 모듈에 둔다.
 * 이 기기만, 처음 잠금 해제 뒤부터 읽을 수 있게 저장한다 (백업으로 다른 폰에 옮겨가지 않게).
 */
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const secureStorage = {
  getItemAsync: (key: string) => SecureStore.getItemAsync(key, STORE_OPTIONS),
  setItemAsync: (key: string, value: string) => SecureStore.setItemAsync(key, value, STORE_OPTIONS),
  deleteItemAsync: (key: string) => SecureStore.deleteItemAsync(key, STORE_OPTIONS),
};
export const sessionManager = new SessionManager(API_BASE_URL ? createAuthApi(API_BASE_URL) : null, secureStorage);

/**
 * 앱 시작 때 게스트 세션을 준비한다 (AUTH-01). 화면을 막지 않는다:
 * 싱글은 계정 없이도 할 수 있으므로, 세션은 뒤에서 준비되고 필요한 화면만 상태를 본다.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const manager = sessionManager;
  const [state, setState] = useState<SessionState | null>(null);

  const start = useCallback(() => {
    let cancelled = false;
    setState(null);
    manager
      .start()
      .catch((error: unknown): SessionState => ({ status: 'offline', reason: String(error), hasSavedAccount: false }))
      .then((result) => {
        if (result.status === 'offline') console.warn('[session] 서버에 연결하지 못했습니다:', result.reason);
        if (!cancelled) setState(result);
      });
    return () => {
      cancelled = true;
    };
  }, [manager]);

  useEffect(() => start(), [start]);
  // 다른 화면의 요청이 토큰을 새로 받다가 계정이 바뀌어도 화면이 따라가게 한다
  useEffect(() => manager.subscribe(setState), [manager]);

  const value = useMemo(
    () => ({
      state,
      manager,
      retry: () => void start(),
      setUser: (user: UserInfo) => setState(manager.updateUser(user)),
      startOver: async (deletedUserId: string) => {
        setState(await manager.restartAfterDeletion(deletedUserId));
      },
    }),
    [state, manager, start],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession은 SessionProvider 안에서만 쓸 수 있다');
  return value;
}

/** 화면 표시용 한 줄 */
export function describeSession(state: SessionState | null): string {
  if (!state) return '계정 확인 중';
  switch (state.status) {
    case 'signed-in':
      return `${state.user.nickname}${state.user.isGuest ? ' (게스트)' : ''}`;
    case 'offline':
      return state.hasSavedAccount ? '오프라인 (계정은 그대로)' : '오프라인 (계정 없음)';
    case 'no-server':
      return '서버 주소 없음';
  }
}

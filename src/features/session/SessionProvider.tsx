import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { API_BASE_URL } from '@/net/apiBaseUrl';
import { createAuthApi } from '@/net/authClient';
import { SessionManager, type SessionState } from '@/store/sessionManager';

type SessionContextValue = {
  /** 아직 확인 중이면 null */
  state: SessionState | null;
  manager: SessionManager;
  /** 오프라인이었다가 다시 시도할 때 */
  retry: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * 앱 시작 때 게스트 세션을 준비한다 (AUTH-01). 화면을 막지 않는다:
 * 싱글은 계정 없이도 할 수 있으므로, 세션은 뒤에서 준비되고 필요한 화면만 상태를 본다.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const manager = useMemo(
    () => new SessionManager(API_BASE_URL ? createAuthApi(API_BASE_URL) : null, SecureStore),
    [],
  );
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

  const value = useMemo(() => ({ state, manager, retry: () => void start() }), [state, manager, start]);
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

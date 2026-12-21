import type { AuthApi, AuthResponse, UserInfo } from '@/net/authClient';

/** expo-secure-store와 같은 모양 (iOS Keychain / Android Keystore). 테스트에서는 메모리 구현 */
export type SecureStorage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export const REFRESH_TOKEN_KEY = 'laserops.refreshToken';

/** access token 만료 이만큼 전부터는 미리 새로 받는다 */
const EXPIRY_MARGIN_MS = 30_000;

export type SessionState =
  | { status: 'signed-in'; user: UserInfo }
  /** 서버에 못 닿음. 저장된 토큰은 지우지 않았으니 다음에 다시 시도하면 된다. 싱글은 그대로 할 수 있다 */
  | { status: 'offline'; reason: string; hasSavedAccount: boolean }
  /** 서버 주소가 설정되지 않음 */
  | { status: 'no-server' };

type Access = { token: string; expiresAt: number };

/**
 * 게스트 세션 관리 (AUTH-01). 규칙은 docs/contracts/auth.md
 * - refresh token은 보안 저장소에만, access token은 메모리에만 둔다
 * - 저장된 refresh token이 있으면 refresh, 없을 때만 게스트를 새로 만든다
 * - 서버가 refresh를 거절(401)하면 토큰을 지우고 게스트를 새로 시작한다
 * - 서버에 못 닿으면 토큰을 지우지 않는다. 오프라인일 때 계정이 날아가거나 게스트가 여러 개 생기면 안 된다
 * - 동시에 여러 곳에서 토큰을 달라고 해도 refresh는 한 번만 한다 (회전 토큰을 두 번 쓰면 서버가 탈취로 본다)
 */
export class SessionManager {
  private access: Access | null = null;
  private user: UserInfo | null = null;
  private inFlight: Promise<SessionState> | null = null;

  constructor(
    private readonly api: AuthApi | null,
    private readonly storage: SecureStorage,
    private readonly now: () => number = Date.now,
  ) {}

  /** 앱 시작 때 부른다. 이미 진행 중이면 같은 결과를 기다린다 */
  start(): Promise<SessionState> {
    return this.singleFlight(() => this.establish());
  }

  /** 유효한 access token. 만료가 가까우면 새로 받고, 못 받으면 null */
  async getAccessToken(): Promise<string | null> {
    if (this.access && this.access.expiresAt - EXPIRY_MARGIN_MS > this.now()) return this.access.token;
    const state = await this.singleFlight(() => this.establish());
    return state.status === 'signed-in' ? (this.access?.token ?? null) : null;
  }

  /**
   * 토큰이 필요한 API 호출. 401이면 토큰을 새로 받아 한 번만 다시 부른다.
   * call이 받은 토큰으로 요청하고, 401이었는지를 돌려줘야 한다.
   */
  async withAccessToken<T>(call: (accessToken: string) => Promise<{ unauthorized: boolean; value: T }>): Promise<T | null> {
    const token = await this.getAccessToken();
    if (!token) return null;
    const first = await call(token);
    if (!first.unauthorized) return first.value;

    this.access = null;
    const retryToken = await this.getAccessToken();
    if (!retryToken) return null;
    const second = await call(retryToken);
    return second.unauthorized ? null : second.value;
  }

  private singleFlight(task: () => Promise<SessionState>): Promise<SessionState> {
    if (!this.inFlight) {
      this.inFlight = task().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  private async establish(): Promise<SessionState> {
    if (!this.api) return { status: 'no-server' };

    const saved = await this.readSavedToken();
    if (saved) {
      const refreshed = await this.api.refresh(saved);
      if (refreshed.kind === 'ok') return this.accept(refreshed.value);
      if (refreshed.kind === 'unreachable') {
        return { status: 'offline', reason: refreshed.reason, hasSavedAccount: true };
      }
      // 401만 "이 토큰은 끝났다"는 뜻이다. 그 밖의 4xx(요청 제한 등)로 계정을 버리면 안 된다
      if (refreshed.status !== 401) {
        return { status: 'offline', reason: `HTTP ${refreshed.status}`, hasSavedAccount: true };
      }
      // 서버가 거절: 만료·재사용·탈퇴. 토큰을 버리고 새 게스트로 시작한다
      await this.clearSavedToken();
    }

    const started = await this.api.startGuest();
    if (started.kind === 'ok') return this.accept(started.value);
    const reason = started.kind === 'unreachable' ? started.reason : `HTTP ${started.status}`;
    return { status: 'offline', reason, hasSavedAccount: false };
  }

  private async accept({ user, tokens }: AuthResponse): Promise<SessionState> {
    // 새 refresh token을 먼저 저장한다. 저장에 실패하면 다음 실행 때 게스트가 새로 생기지만, 이번 실행은 계속한다
    try {
      await this.storage.setItemAsync(REFRESH_TOKEN_KEY, tokens.refreshToken);
    } catch {
      // 보안 저장소 실패는 드물다. 이번 세션은 메모리의 토큰으로 이어간다
    }
    const expiresAt = Date.parse(tokens.accessTokenExpiresAt);
    this.access = { token: tokens.accessToken, expiresAt: Number.isNaN(expiresAt) ? this.now() : expiresAt };
    this.user = user;
    return { status: 'signed-in', user };
  }

  private async readSavedToken(): Promise<string | null> {
    try {
      return await this.storage.getItemAsync(REFRESH_TOKEN_KEY);
    } catch {
      return null;
    }
  }

  private async clearSavedToken(): Promise<void> {
    try {
      await this.storage.deleteItemAsync(REFRESH_TOKEN_KEY);
    } catch {
      // 지우지 못해도 다음 refresh가 다시 401을 받아 같은 길로 온다
    }
  }

  get currentUser(): UserInfo | null {
    return this.user;
  }
}

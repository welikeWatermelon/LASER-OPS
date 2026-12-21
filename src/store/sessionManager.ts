import type { AuthApi, AuthResponse, UserInfo } from '@/net/authClient';

/** expo-secure-store와 같은 모양 (iOS Keychain / Android Keystore). 테스트에서는 메모리 구현 */
export type SecureStorage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

/** 보안 저장소를 읽지 못함 (잠금 상태 등). 토큰이 없는 것과 구분해야 한다 */
const READ_FAILED = Symbol('read-failed');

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
  /** 이번 실행에서 받은 최신 refresh token. 저장소 쓰기가 실패해도 옛 토큰을 다시 쓰지 않게 메모리에도 둔다 */
  private refreshToken: string | null = null;
  private user: UserInfo | null = null;
  private inFlight: Promise<SessionState> | null = null;
  private readonly listeners = new Set<(state: SessionState) => void>();

  constructor(
    private readonly api: AuthApi | null,
    private readonly storage: SecureStorage,
    private readonly now: () => number = Date.now,
  ) {}

  /** 앱 시작 때 부른다. 이미 진행 중이면 같은 결과를 기다린다 */
  start(): Promise<SessionState> {
    return this.singleFlight(() => this.establish());
  }

  /**
   * 이 access token을 서버가 받지 않았다 (HTTP가 아닌 곳, 예: WebSocket 연결에서 401).
   * 다음 [getAccessToken]이 새로 받게 한다. 그사이 이미 바뀐 토큰이면 건드리지 않는다
   */
  invalidateAccessToken(token: string) {
    if (this.access?.token === token) this.access = null;
  }

  /** 유효한 access token. 만료가 가까우면 새로 받고, 못 받으면 null */
  async getAccessToken(): Promise<string | null> {
    if (this.access && this.access.expiresAt - EXPIRY_MARGIN_MS > this.now()) return this.access.token;
    const state = await this.singleFlight(() => this.establish());
    return state.status === 'signed-in' ? (this.access?.token ?? null) : null;
  }

  /** 계정이 바뀌면(새 게스트, 탈퇴 뒤 다시 시작) 알려준다. 반환값을 부르면 그만 받는다 */
  subscribe(listener: (state: SessionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * 토큰이 필요한 API 호출. 401이면 토큰을 새로 받아 한 번만 다시 부른다.
   * call이 받은 토큰으로 요청하고, 401이었는지를 돌려줘야 한다.
   * **토큰을 새로 받는 사이 다른 계정(새 게스트)이 됐으면 다시 부르지 않는다** (탈퇴·닉네임·기록 제출이 엉뚱한 계정으로 가지 않게)
   */
  async withAccessToken<T>(call: (accessToken: string) => Promise<{ unauthorized: boolean; value: T }>): Promise<T | null> {
    const token = await this.getAccessToken();
    if (!token) return null;
    const owner = this.user?.id ?? null;
    const first = await call(token);
    if (!first.unauthorized) return first.value;

    // 그사이 다른 요청이 이미 새 토큰을 받았다면 그건 버리지 않는다
    if (this.access?.token === token) this.access = null;
    const retryToken = await this.getAccessToken();
    if (!retryToken) return null;
    if (owner !== null && this.user?.id !== owner) return null;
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

    const saved = this.refreshToken ?? (await this.readSavedToken());
    if (saved === READ_FAILED) {
      // 저장소를 못 읽었다고 게스트를 새로 만들면 저장된 계정을 덮어쓴다. 다음에 다시 시도한다
      return { status: 'offline', reason: '보안 저장소를 읽지 못함', hasSavedAccount: true };
    }
    if (saved) {
      const refreshed = await this.api.refresh(saved);
      if (refreshed.kind === 'ok') return this.accept(refreshed.value);
      if (refreshed.kind === 'unreachable') {
        return { status: 'offline', reason: refreshed.reason, hasSavedAccount: true };
      }
      // 401은 "이 토큰은 끝났다", 400은 "토큰 모양이 잘못됐다"는 뜻이다.
      // 그 밖의 4xx(요청 제한 등)로 계정을 버리면 안 된다
      if (refreshed.status !== 401 && refreshed.status !== 400) {
        return { status: 'offline', reason: `HTTP ${refreshed.status}`, hasSavedAccount: true };
      }
      // 서버가 거절: 만료·재사용·탈퇴. 토큰을 버리고 새 게스트로 시작한다.
      // 서버가 토큰을 회전한 직후 앱이 꺼지거나 응답을 잃은 경우도 여기로 온다 (그 게스트의 기록은 잃는다. 계약과 같음)
      this.refreshToken = null;
      await this.clearSavedToken();
    }

    const started = await this.api.startGuest();
    if (started.kind === 'ok') return this.accept(started.value);
    const reason = started.kind === 'unreachable' ? started.reason : `HTTP ${started.status}`;
    return { status: 'offline', reason, hasSavedAccount: false };
  }

  private async accept({ user, tokens }: AuthResponse): Promise<SessionState> {
    // 새 refresh token을 먼저 저장한다. 저장에 실패해도 메모리의 토큰으로 이번 실행은 계속한다
    // (다음 실행 때는 옛 토큰이 남아 401 → 새 게스트가 된다)
    this.refreshToken = tokens.refreshToken;
    try {
      await this.storage.setItemAsync(REFRESH_TOKEN_KEY, tokens.refreshToken);
    } catch {
      // 보안 저장소 실패는 드물다. 이번 세션은 메모리의 토큰으로 이어간다
    }
    const expiresAt = Date.parse(tokens.accessTokenExpiresAt);
    this.access = { token: tokens.accessToken, expiresAt: Number.isNaN(expiresAt) ? this.now() : expiresAt };
    const changed = this.user?.id !== user.id;
    this.user = user;
    const state: SessionState = { status: 'signed-in', user };
    if (changed) this.notify(state);
    return state;
  }

  private async readSavedToken(): Promise<string | null | typeof READ_FAILED> {
    try {
      return await this.storage.getItemAsync(REFRESH_TOKEN_KEY);
    } catch {
      return READ_FAILED;
    }
  }

  private async clearSavedToken(): Promise<void> {
    try {
      await this.storage.deleteItemAsync(REFRESH_TOKEN_KEY);
    } catch {
      // 지우지 못해도 다음 refresh가 다시 401을 받아 같은 길로 온다
    }
  }

  /** 서버가 바꾼 계정 정보(닉네임 등)를 반영한다. 그사이 다른 계정이 됐으면 무시하고 지금 계정을 돌려준다 */
  updateUser(user: UserInfo): SessionState {
    if (this.user && this.user.id !== user.id) return { status: 'signed-in', user: this.user };
    this.user = user;
    const state: SessionState = { status: 'signed-in', user };
    this.notify(state);
    return state;
  }

  /**
   * [deletedUserId]가 탈퇴했다. 이 기기가 아직 그 계정이면 토큰을 지우고 새 게스트로 시작한다.
   * 그사이 다른 요청이 이미 새 게스트를 만들었으면 그 계정을 그대로 쓴다 (게스트를 두 번 만들거나 새 계정을 지우지 않게).
   * 돌고 있는 refresh가 끝난 뒤, 다른 refresh와 겹치지 않게 한 번에 처리한다
   */
  async restartAfterDeletion(deletedUserId: string): Promise<SessionState> {
    await this.inFlight?.catch(() => undefined);
    return this.singleFlight(async () => {
      if (this.user && this.user.id !== deletedUserId) return { status: 'signed-in', user: this.user };
      this.access = null;
      this.refreshToken = null;
      this.user = null;
      await this.clearSavedToken();
      return this.establish();
    });
  }

  private notify(state: SessionState) {
    this.listeners.forEach((listener) => listener(state));
  }

  get currentUser(): UserInfo | null {
    return this.user;
  }
}

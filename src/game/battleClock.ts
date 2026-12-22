/**
 * 전투 시계: 일시정지하면 게임 시간이 멈춘다 (2026-12-22 영준님 결정).
 * 적 움직임·공격, 연사·장전, 남은 시간, 랭킹 처치 시각(atMs)이 모두 이 시계를 본다.
 * 그래서 멈춘 동안은 게임 안 어떤 것도 흐르지 않고, 서버로 가는 기록에도 멈춘 시간이 빠진다.
 *
 * @param source 바탕 시계 (ms, 단조 증가. 앱은 performance.now)
 */
export class BattleClock {
  private pausedAt: number | null = null;
  /** 지금까지 멈춰 있던 시간 합 */
  private pausedTotal = 0;

  constructor(private readonly source: () => number) {}

  /** 게임 시간. 멈춘 동안은 멈춘 시각에서 그대로다. 함수로 넘겨도 되게 화살표 함수로 둔다 */
  readonly now = (): number => (this.pausedAt ?? this.source()) - this.pausedTotal;

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  pause(): void {
    if (this.pausedAt === null) this.pausedAt = this.source();
  }

  resume(): void {
    if (this.pausedAt === null) return;
    this.pausedTotal += Math.max(0, this.source() - this.pausedAt);
    this.pausedAt = null;
  }
}

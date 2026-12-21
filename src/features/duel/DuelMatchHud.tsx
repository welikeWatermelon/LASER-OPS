import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type DuelMatchView, phaseAt } from '@/game/duelMatch';
import { DuelTrigger } from '@/game/duelTrigger';
import type { ShotMeasurement, ShotRejectReason } from '@/net/protocol';
import { colors, common } from '@/features/ui/theme';

import type { ConnectionStatus, DuelRoomConnection } from './duelRoomConnection';

/**
 * 1:1 경기 화면 HUD. **서버가 보낸 값만 그린다** (HP·점수·판 결과).
 * 발사는 측정값(조준 각도·거리·사람 인식)이 있어야 한다. 측정은 AR 카메라와 UWB가 붙는 빌드에서 들어온다.
 * 측정원이 없는 빌드에서는 개발 모드일 때만 가짜 측정값으로 쏘는 테스트 버튼을 보여준다.
 */
export function DuelMatchHud({
  match,
  status,
  connection,
  measure,
  onForfeit,
}: {
  match: DuelMatchView;
  /** 내 실시간 연결 상태 */
  status: ConnectionStatus;
  connection: DuelRoomConnection;
  /** 지금 조준 측정값. 측정원이 없으면 undefined */
  measure?: () => ShotMeasurement | null;
  onForfeit: () => void;
}) {
  const insets = useSafeAreaInsets();
  // HUD 전체는 1초에 4번만 다시 그린다. 남은 시간은 작은 컴포넌트가 따로 센다
  const now = useNow(250);
  const info = match.info;
  const weapon = info?.weapon;
  // 경기·무기 수치가 같으면 같은 방아쇠 (다시 연결해 MATCH_STATE를 받아도 탄창이 리셋되지 않게)
  const trigger = useMemo(
    () => (weapon ? new DuelTrigger(weapon) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [match.matchId, weapon?.damage, weapon?.rpm, weapon?.magazineSize, weapon?.reloadMs],
  );
  const [lastShot, setLastShot] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 판이 바뀌면 그 자리에서 탄창을 채운다 (첫 프레임부터 맞게)
  const roundRef = useRef<{ trigger: DuelTrigger | null; round: number }>({ trigger: null, round: -1 });
  if (trigger && (roundRef.current.trigger !== trigger || roundRef.current.round !== match.round)) {
    if (roundRef.current.trigger === trigger) trigger.reset();
    roundRef.current = { trigger, round: match.round };
  }

  const phaseNow = phaseAt(match, now);
  const countdown = Math.max(0, Math.ceil((match.startsAt - now) / 1000));
  // 화면 읽기 사용자에게 카운트다운을 읽어 준다 (iOS)
  useEffect(() => {
    if (phaseNow === 'COUNTDOWN' && countdown > 0) AccessibilityInfo.announceForAccessibility(String(countdown));
    if (phaseNow === 'LIVE') AccessibilityInfo.announceForAccessibility('시작');
  }, [phaseNow, countdown]);

  if (!info || !trigger) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.big}>경기 준비 중…</Text>
      </View>
    );
  }

  const phase = phaseNow;
  const ammo = trigger.read(now);
  const online = status === 'connected';
  const live = phase === 'LIVE' && online;

  const fire = (measurement: ShotMeasurement | null) => {
    // 화면 갱신 주기와 상관없이 누른 순간의 시각으로 판단하고, 같은 시각을 보낸다
    const t = Date.now();
    if (!measurement || phaseAt(match, t) !== 'LIVE' || !trigger.canFire(t)) return;
    const shotId = randomUUID();
    if (!connection.hitAuthority.submit({ shotId, firedAt: t, weaponCode: info.me.weaponCode, measurement })) {
      setNotice('연결이 끊겨 쏘지 못했어요');
      return;
    }
    trigger.pull(t);
    setNotice(null);
    setLastShot(shotId);
  };

  const rejected = match.lastRejection && match.lastRejection.shotId === lastShot ? REJECT_LABEL[match.lastRejection.reason] : null;
  const lossIn = match.opponentLossAt ? Math.max(0, Math.ceil((match.opponentLossAt - now) / 1000)) : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" onPress={onForfeit} hitSlop={12}>
          <Text style={styles.link}>포기</Text>
        </Pressable>
        <Text style={styles.round}>
          {match.round > 0 ? `${match.round}판` : ''} · {info.bestOf}판 {Math.floor(info.bestOf / 2) + 1}선승
        </Text>
        {phase === 'LIVE' ? <RoundTimer endsAt={match.endsAt} /> : <View style={styles.timerSlot} />}
      </View>

      <View style={styles.scoreRow}>
        <Side name={info.me.nickname} hp={match.hp.me} maxHp={info.playerHp} align="left" />
        <Text style={styles.score} accessibilityLabel={`점수 ${match.score.me} 대 ${match.score.opponent}`}>
          {match.score.me} : {match.score.opponent}
        </Text>
        <Side name={info.opponent.nickname} hp={match.hp.opponent} maxHp={info.playerHp} align="right" />
      </View>

      {!online && (
        <View style={[styles.banner, styles.bannerWarn]} accessibilityLiveRegion="assertive">
          <Text style={styles.bannerText}>내 연결이 끊겨 다시 연결하는 중이에요 · 10초 안에 돌아오지 못하면 이 판은 져요</Text>
        </View>
      )}
      {!match.opponentConnected && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            상대 연결이 끊겼어요{lossIn !== null ? ` · ${lossIn}초 안에 안 돌아오면 이 판은 내 승리` : ''}
          </Text>
        </View>
      )}

      <View style={styles.center}>
        {phase === 'WAITING' && <Text style={styles.big}>곧 시작해요</Text>}
        {phase === 'COUNTDOWN' && <Text style={styles.countdown}>{countdown}</Text>}
        {phase === 'ENDING' && <Text style={styles.big}>시간 종료</Text>}
        {phase === 'BREAK' && (
          <Text style={styles.big}>
            {match.lastRoundEnd ? ROUND_RESULT[match.lastRoundEnd.winner] : '다음 판 준비'}
            {match.lastRoundEnd ? `\n${END_REASON[match.lastRoundEnd.reason]}` : ''}
          </Text>
        )}
        {phase === 'LIVE' && <Text style={styles.crosshair}>+</Text>}
        {(notice ?? rejected) && <Text style={styles.rejected}>{notice ?? rejected}</Text>}
      </View>

      <View style={styles.bottom}>
        <Text style={styles.ammo} accessibilityLabel={`남은 탄 ${ammo.ammo}발`}>
          {ammo.reloadingUntil !== null ? '장전 중…' : `${ammo.ammo} / ${info.weapon.magazineSize}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={!live}
          onPress={() => trigger.reload(Date.now())}
          style={({ pressed }) => [common.buttonSecondary, !live && common.buttonDisabled, pressed && common.buttonPressed]}
        >
          <Text style={common.buttonSecondaryLabel}>장전</Text>
        </Pressable>
        {measure ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="발사"
            disabled={!live}
            onPress={() => fire(measure())}
            style={({ pressed }) => [styles.fire, !live && common.buttonDisabled, pressed && common.buttonPressed]}
          >
            <Text style={styles.fireLabel}>발사</Text>
          </Pressable>
        ) : (
          <View style={styles.noSensor}>
            <Text style={styles.noSensorText}>조준·거리 측정은 개발 빌드(AR·UWB)에서 켜져요</Text>
            {__DEV__ && (
              <Pressable
                accessibilityRole="button"
                disabled={!live}
                onPress={() => fire(TEST_MEASUREMENT)}
                style={({ pressed }) => [common.buttonSecondary, !live && common.buttonDisabled, pressed && common.buttonPressed]}
              >
                <Text style={common.buttonSecondaryLabel}>개발용 테스트 발사</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

/** 개발 모드 전용. 정면 3m에 사람이 있다고 치고 쏜다 (서버 판정 흐름 확인용) */
const TEST_MEASUREMENT: ShotMeasurement = { angleDeg: 1, distanceM: 3, personDetected: true };

const REJECT_LABEL: Record<ShotRejectReason, string> = {
  ROUND_NOT_ACTIVE: '지금은 쏠 수 없어요',
  NOT_A_PLAYER: '경기에 들어와 있지 않아요',
  DUPLICATE: '이미 처리한 발사예요',
  WRONG_WEAPON: '고른 무기와 달라요',
  TOO_FAST: '너무 빨리 쐈어요',
  RELOADING: '장전 중이에요',
  BAD_TIME: '시계가 맞지 않아요. 연결을 확인해 주세요',
};

const ROUND_RESULT = { ME: '이번 판 승리!', OPPONENT: '이번 판 패배', DRAW: '이번 판 무승부' } as const;
export const END_REASON = { KO: 'HP 0', TIME: '시간 종료', FORFEIT: '상대 포기', DISCONNECT: '연결 끊김' } as const;

/** 남은 시간만 0.1초마다 다시 그린다 */
function RoundTimer({ endsAt }: { endsAt: number }) {
  const now = useNow(100);
  const secondsLeft = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return (
    <Text style={styles.timer} accessibilityLabel={`남은 시간 ${secondsLeft}초`}>
      {secondsLeft}s
    </Text>
  );
}

function Side({ name, hp, maxHp, align }: { name: string; hp: number; maxHp: number; align: 'left' | 'right' }) {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  return (
    <View style={[styles.side, align === 'right' && styles.sideRight]}>
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
      <View
        style={styles.hpTrack}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${name} HP`}
        accessibilityValue={{ min: 0, max: maxHp, now: hp }}
      >
        <View style={[styles.hpFill, { width: `${ratio * 100}%` }, align === 'right' && styles.hpFillRight]} />
      </View>
      <Text style={styles.hpText}>HP {hp}</Text>
    </View>
  );
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { color: colors.subtext, fontSize: 15 },
  round: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  timer: { color: colors.text, fontSize: 18, fontWeight: '800', minWidth: 48, textAlign: 'right' },
  timerSlot: { minWidth: 48 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  score: { color: colors.text, fontSize: 28, fontWeight: '900' },
  side: { flex: 1, gap: 4 },
  sideRight: { alignItems: 'flex-end' },
  name: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hpTrack: { alignSelf: 'stretch', height: 10, borderRadius: 5, backgroundColor: colors.panel, overflow: 'hidden' },
  hpFill: { height: '100%', backgroundColor: colors.success },
  hpFillRight: { alignSelf: 'flex-end', backgroundColor: colors.danger },
  hpText: { color: colors.subtext, fontSize: 12 },
  banner: { padding: 10, borderRadius: 8, backgroundColor: colors.panelHighlight },
  bannerWarn: { borderWidth: 1, borderColor: colors.danger },
  bannerText: { color: colors.text, fontSize: 14 },
  big: { color: colors.text, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  countdown: { color: colors.accent, fontSize: 96, fontWeight: '900' },
  crosshair: { color: colors.accent, fontSize: 48, fontWeight: '300' },
  rejected: { color: colors.danger, fontSize: 14 },
  bottom: { gap: 12, alignItems: 'center' },
  ammo: { color: colors.text, fontSize: 18, fontWeight: '700' },
  fire: { width: 120, height: 120, borderRadius: 60, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  fireLabel: { color: colors.onAccent, fontSize: 22, fontWeight: '900' },
  noSensor: { alignItems: 'center', gap: 8 },
  noSensorText: { color: colors.subtext, fontSize: 13, textAlign: 'center' },
});

import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type DuelMatchView, phaseAt } from '@/game/duelMatch';
import { DuelTrigger } from '@/game/duelTrigger';
import type { ShotMeasurement, ShotRejectReason } from '@/net/protocol';
import { colors, common } from '@/features/ui/theme';

import type { DuelRoomConnection } from './duelRoomConnection';

/**
 * 1:1 경기 화면 HUD. **서버가 보낸 값만 그린다** (HP·점수·판 결과).
 * 발사는 측정값(조준 각도·거리·사람 인식)이 있어야 한다. 측정은 AR 카메라와 UWB가 붙는 개발 빌드에서 들어온다.
 * Expo Go에서는 측정원이 없어서, 개발 모드일 때만 가짜 측정값으로 쏘는 테스트 버튼을 보여준다.
 */
export function DuelMatchHud({
  match,
  connection,
  measure,
  onForfeit,
}: {
  match: DuelMatchView;
  connection: DuelRoomConnection;
  /** 지금 조준 측정값. 측정원이 없으면 undefined */
  measure?: () => ShotMeasurement | null;
  onForfeit: () => void;
}) {
  const insets = useSafeAreaInsets();
  const now = useNow(100);
  const info = match.info;
  const trigger = useMemo(() => (info ? new DuelTrigger(info.weapon) : null), [info]);
  const [lastShot, setLastShot] = useState<string | null>(null);

  // 판이 바뀌면 탄창을 채운다
  useEffect(() => trigger?.reset(), [trigger, match.round]);

  if (!info || !trigger) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.big}>경기 준비 중…</Text>
      </View>
    );
  }

  const phase = phaseAt(match, now);
  const ammo = trigger.read(now);
  const secondsLeft = Math.max(0, Math.ceil((match.endsAt - now) / 1000));
  const countdown = Math.max(0, Math.ceil((match.startsAt - now) / 1000));
  const live = phase === 'LIVE';

  const fire = (measurement: ShotMeasurement | null) => {
    if (!live || !measurement || !trigger.pull(Date.now())) return;
    const shotId = randomUUID();
    setLastShot(shotId);
    connection.hitAuthority.submit({ shotId, firedAt: Date.now(), weaponCode: info.me.weaponCode, measurement });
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
        <Text style={styles.timer} accessibilityLabel={`남은 시간 ${secondsLeft}초`}>
          {live ? `${secondsLeft}s` : ''}
        </Text>
      </View>

      <View style={styles.scoreRow}>
        <Side name={info.me.nickname} hp={match.hp.me} maxHp={info.playerHp} align="left" />
        <Text style={styles.score} accessibilityLabel={`점수 ${match.score.me} 대 ${match.score.opponent}`}>
          {match.score.me} : {match.score.opponent}
        </Text>
        <Side name={info.opponent.nickname} hp={match.hp.opponent} maxHp={info.playerHp} align="right" />
      </View>

      {!match.opponentConnected && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            상대 연결이 끊겼어요{lossIn !== null ? ` · ${lossIn}초 안에 안 돌아오면 이 판은 내 승리` : ''}
          </Text>
        </View>
      )}

      <View style={styles.center}>
        {phase === 'WAITING' && <Text style={styles.big}>곧 시작해요</Text>}
        {phase === 'COUNTDOWN' && (
          <Text style={styles.countdown} accessibilityLiveRegion="polite">
            {countdown}
          </Text>
        )}
        {phase === 'BREAK' && (
          <Text style={styles.big}>
            {match.lastRoundEnd ? ROUND_RESULT[match.lastRoundEnd.winner] : '다음 판 준비'}
            {match.lastRoundEnd ? `\n${END_REASON[match.lastRoundEnd.reason]}` : ''}
          </Text>
        )}
        {live && <Text style={styles.crosshair}>+</Text>}
        {rejected && <Text style={styles.rejected}>{rejected}</Text>}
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
          <Text style={common.buttonLabel}>장전</Text>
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
                <Text style={common.buttonLabel}>개발용 테스트 발사</Text>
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

function Side({ name, hp, maxHp, align }: { name: string; hp: number; maxHp: number; align: 'left' | 'right' }) {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  return (
    <View style={[styles.side, align === 'right' && styles.sideRight]}>
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
      <View style={styles.hpTrack} accessibilityLabel={`${name} HP ${hp}`}>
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
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  score: { color: colors.text, fontSize: 28, fontWeight: '900' },
  side: { flex: 1, gap: 4 },
  sideRight: { alignItems: 'flex-end' },
  name: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hpTrack: { alignSelf: 'stretch', height: 10, borderRadius: 5, backgroundColor: colors.panel, overflow: 'hidden' },
  hpFill: { height: '100%', backgroundColor: colors.success },
  hpFillRight: { alignSelf: 'flex-end', backgroundColor: colors.accent },
  hpText: { color: colors.subtext, fontSize: 12 },
  banner: { padding: 10, borderRadius: 8, backgroundColor: colors.panelHighlight },
  bannerText: { color: colors.text, fontSize: 14 },
  big: { color: colors.text, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  countdown: { color: colors.accent, fontSize: 96, fontWeight: '900' },
  crosshair: { color: colors.accent, fontSize: 48, fontWeight: '300' },
  rejected: { color: colors.accent, fontSize: 14 },
  bottom: { gap: 12, alignItems: 'center' },
  ammo: { color: colors.text, fontSize: 18, fontWeight: '700' },
  fire: { width: 120, height: 120, borderRadius: 60, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  fireLabel: { color: '#fff', fontSize: 22, fontWeight: '900' },
  noSensor: { alignItems: 'center', gap: 8 },
  noSensorText: { color: colors.subtext, fontSize: 13, textAlign: 'center' },
});

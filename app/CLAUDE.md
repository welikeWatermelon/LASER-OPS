# app/ (React Native + Expo + ViroReact)

루트 `CLAUDE.md`를 먼저 읽는다. 이 파일은 앱 폴더 규칙이다.

## 폴더 구조

```
src/app/              화면 라우팅 (Expo Router)
src/game/             게임 코어. 순수 TypeScript
src/ar/               ViroReact 씬, 적 모델, 카메라 포즈 읽기
src/features/<기능>/  화면 조립 (single, duel, multi, auth, ranking, settings)
src/net/              REST·WebSocket 클라이언트, protocol.ts(계약 타입)
src/store/            설정·진행도 로컬 저장
src/config/           기본 게임 설정 JSON (서버 game_configs와 같은 모양)
native/uwb/           (2단계) Swift Nearby Interaction 모듈
```

## 규칙

- **`src/game/`은 ViroReact, React Native를 import하지 않는다.** 그래야 jest로 테스트하고 1:1에서 그대로 쓴다.
- **명중은 `HitAuthority`를 통해서만 확정한다.**
  - 싱글: `LocalHitAuthority`가 폰에서 계산해 `HitConfirmed`를 만든다
  - 1:1·멀티: `ServerHitAuthority`가 FIRE를 보내고 서버의 HIT를 받아 같은 `HitConfirmed`로 넘긴다
  - 게임 코어는 `HitConfirmed`를 받았을 때만 HP를 깎고 적을 없앤다. 싱글도 예외 없음
- 명중 계산은 각도 방식: 조준 방향과 대상 중심 방향 사이 각도가 `atan(radius / distance)` 이내면 명중 (`docs/contracts/game-events.md`)
- HUD는 게임 코어 상태만 보고 그린다
- 무기 스탯은 `src/config/`의 JSON(나중엔 서버에서 받은 값)에서 읽는다. 연사 속도 제한은 코어에서 건다

## 빌드

- Expo Go는 쓰지 않는다 (ViroReact 네이티브 모듈 때문). EAS development build만 쓴다
- iOS 빌드는 EAS 클라우드. Mac 없음
- 확인한 Expo SDK·ViroReact 버전과 근거를 아래에 적어둔다

## 버전 기록

- Expo SDK: (세션 C에서 기록)
- @reactvision/react-viro: (세션 C에서 기록)

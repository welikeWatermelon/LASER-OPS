# LASER OPS 앱

폰 카메라로 실제 공간을 전장으로 만드는 AR 레이저 태그 앱. 첫 출시 목표는 1:1 대결이다.
서버는 별도 레포 `welikeWatermelon/LASER-OPS-server`에 있다.

## 스택

- React Native (Expo) + ViroReact, TypeScript, Expo Router
- iOS 먼저 (iPhone 11 이상). 빌드는 EAS 클라우드, Mac 없음
- Apple Developer Program 가입 전까지(영준님 결정, 2026-12-21) iPhone 확인은 Expo Go로 한다. 전투는 Expo Go에 들어 있는 모듈(expo-camera, expo-sensors)만 쓰는 카메라+자이로 방식(`src/features/battle`)
- ViroReact(진짜 AR)는 Expo Go에 없어서 EAS development build에서만 돈다. ViroReact를 import하는 코드는 `isExpoGo`로 갈라 `require`로 불러온다 (`src/app/ar-test.tsx` 참고)

## 원칙

1. **화면과 연출은 앱, 승패와 기록은 서버가 확정한다.**
   - 싱글: 앱이 혼자 판정한다. 결과·기록은 서버로 보내 검증받는다
   - 사람끼리 하는 모드(1:1, 멀티): 앱은 "쐈다"와 측정값만 보낸다. 명중·HP·점수는 서버가 보낸 값만 화면에 반영한다
2. **1:1이 첫 출시 목표다.** 싱글 코드도 판정 주체(앱/서버)를 갈아끼울 수 있게 짠다. 발사·명중 이벤트 모양은 `docs/contracts/game-events.md`를 따른다.
3. 무기·적 스탯은 코드에 박지 않는다. 서버 설정(`game_configs`)과 같은 모양의 데이터에서 읽는다.
4. 지금 단계에서 필요 없는 기능을 미리 만들지 않는다. 범위는 이슈를 따른다.

## 폴더 구조

```
src/app/              화면 라우팅 (Expo Router)
src/game/             게임 코어. 순수 TypeScript
src/ar/               ViroReact 씬, 적 모델, 카메라 포즈 읽기
src/gfx/              카메라 위에 겹치는 3D (expo-gl + three.js, @react-three/fiber/native). 총 뷰모델·적 3D
src/features/<기능>/  화면 조립 (single, duel, multi, auth, ranking, settings)
src/net/              REST·WebSocket 클라이언트, protocol.ts(계약 타입)
src/store/            설정·진행도 로컬 저장
src/config/           기본 게임 설정 JSON (서버 game_configs와 같은 모양)
assets/models/        3D 모델 GLB (weapon/, enemy/<종류>/). 규칙은 budgets.json, 검사는 npm run check:models
native/uwb/           (2단계) Swift Nearby Interaction 모듈
docs/                 기준 문서
```

## 3D 렌더 (dev/orders/002 GFX-01, 2026-12-22)

- Expo Go 단계에서는 expo-gl + three.js(@react-three/fiber/native)로 카메라 위에 투명하게 그린다. ViroReact는 개발 빌드가 생기면 같은 GLB로 옮긴다
- 그래서 애니메이션은 ViroReact처럼 "한 번에 클립 하나"만 튼다 (`src/gfx/gunAnimator.ts`). 섞어야 하는 자세(정조준)는 코드로 더한다
- 3D가 실패하면 2D로 대신한다 (GlErrorBoundary). 화면 판정·HP는 3D와 상관없이 게임 코어가 정한다
- GLB의 노드·애니메이션 이름은 `assets/models/budgets.json`이 기준이다. 에셋을 바꾸면 `npm run check:models`가 CI에서 검사한다

## 게임 코어 규칙

- **`src/game/`은 ViroReact, React Native를 import하지 않는다.** jest로 테스트하고 1:1에서 그대로 쓰기 위해서다
- **명중은 `HitAuthority`를 통해서만 확정한다.**
  - 싱글: `LocalHitAuthority`가 폰에서 계산해 `HitConfirmed`를 만든다
  - 1:1·멀티: `ServerHitAuthority`가 FIRE를 보내고 서버의 HIT를 받아 같은 `HitConfirmed`로 넘긴다
  - 게임 코어는 `HitConfirmed`를 받았을 때만 HP를 깎고 적을 없앤다. 싱글도 예외 없음
- 명중 계산은 각도 방식: 조준 방향과 대상 중심 방향 사이 각도가 `atan(radius / distance)` 이내면 명중
- HUD는 게임 코어 상태만 보고 그린다
- 연사 속도 제한은 코어에서 건다 (서버도 따로 검사한다)

## 기준 문서

- `docs/spec.md` — 기획안 명세서 (기능 ID, 판정 로직, 데이터 모델, 실시간 프로토콜, 비기능 요구사항)
- `docs/screens.md` — 화면 설계 18개, 화면별 REST·WebSocket API
- `docs/contracts/` — 앱·서버 계약의 **복사본**. 기준본은 서버 레포에 있다. 여기서 직접 고치지 않는다
- `spec.md`, `screens.md`는 기획 쪽 원본을 옮긴 것이라 직접 고치지 않는다

## 서버 코드를 봐야 할 때

서버 레포를 옆 폴더에 받아두고 `claude --add-dir ../LASER-OPS-server`로 읽는다. 서버 레포는 읽기만 하고 고치지 않는다.

## 개발 환경

- Windows. 터미널은 MSYS2 UCRT64(bash) 또는 PowerShell. iPhone 1대, Mac 없음
- 명령어를 안내할 때는 어느 터미널·어느 폴더에서 치는지 항상 적는다. bash에서는 경로 구분자로 `/`를 쓴다
- Apple 로그인, 기기 등록(`eas device:create`), 빌드(`eas build`), 결제처럼 계정이 필요한 명령은 직접 실행하지 말고 순서를 정리해서 사람에게 넘긴다

## 버전 기록

2026-12-21 확인. 올릴 때는 아래 근거 문서의 지원 표를 먼저 보고 Expo·RN·Viro를 같이 맞춘다.

- Expo SDK: **58** (React Native 0.88, React 19.3, New Architecture 필수)
  - 근거: [ViroReact 설치 문서](https://viro-community.readme.io/docs/installation-instructions) — "ViroReact 3.2, 3.3, 3.4 and 3.5 … require React Native 0.88 and Expo SDK 58, with the New Architecture (Fabric)"
  - 근거: [Expo 연동 문서](https://viro-community.readme.io/docs/integrating-with-expo) — peer 범위 `expo >=58.0.0 <59.0.0`, `react-native >=0.88.0 <0.89.0`. Expo Go 미지원
- @reactvision/react-viro: **3.5.1** ([릴리스](https://github.com/ReactVision/viro/releases/tag/v3.5.1)). Expo SDK 57은 3.1.x에 머물러야 한다

## 브랜치·커밋

- `main`은 항상 동작하는 상태. 작업은 브랜치에서 하고 PR로 합친다
- 브랜치: `feature/<기능ID>-<짧은설명>` (예: `feature/GAME-03-fire`), 버그는 `fix/...`, 설정은 `chore/...`
- 커밋: `<type>(<기능ID 또는 범위>): 내용` (예: `feat(GAME-03): 발사 버튼 추가`)
  - type: feat, fix, refactor, test, docs, chore
- PR 설명에 관련 이슈(`Closes #번호`), 확인 방법, 스크린샷·녹화를 적는다

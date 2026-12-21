# LASER OPS

폰 카메라로 실제 공간을 전장으로 만드는 AR 레이저 태그 앱. 첫 출시 목표는 1:1 대결이다.

## 스택

| 폴더 | 내용 |
| --- | --- |
| `app/` | React Native (Expo) + ViroReact, TypeScript. iOS 먼저, 빌드는 EAS 클라우드 |
| `backend/` | Kotlin + Spring Boot, PostgreSQL, Redis, WebSocket(STOMP). 모놀리식 + 패키지 모듈 분리 |
| `infra/` | 로컬 개발용 docker-compose (PostgreSQL, Redis) |
| `docs/` | 기준 문서. 작업 전에 관련 부분을 읽는다 |

폴더 안에 `CLAUDE.md`가 있으면 그 폴더 작업 때 같이 읽는다.

## 원칙

1. **화면과 연출은 앱, 승패와 기록은 서버가 확정한다.**
   - 싱글: 앱이 혼자 판정한다. 결과·기록은 서버가 검증해서 저장한다.
   - 사람끼리 하는 모드(1:1, 멀티): 앱은 "쐈다"와 측정값만 보낸다. 명중·HP·점수는 서버가 보낸 값만 화면에 반영한다.
2. **1:1이 첫 출시 목표다.** 싱글 코드도 판정 주체(앱/서버)를 갈아끼울 수 있게 짠다. 발사·명중 이벤트 모양은 `docs/contracts/game-events.md`를 따른다.
3. 무기·적 스탯은 코드에 박지 않는다. 서버 설정(`game_configs`)과 같은 모양의 데이터에서 읽는다.
4. 지금 단계에서 필요 없는 기능을 미리 만들지 않는다. 범위는 이슈와 지시서를 따른다.

## 기준 문서

- `docs/spec.md` — 기획안 명세서 (기능 ID, 판정 로직, 데이터 모델, 실시간 프로토콜, 비기능 요구사항)
- `docs/screens.md` — 화면 설계 18개, 화면별 REST·WebSocket API
- `docs/contracts/` — 앱과 서버가 같이 지키는 계약
- `docs/spec.md`, `docs/screens.md`는 기획 쪽 원본을 옮긴 것이라 직접 고치지 않는다. 바뀌어야 하면 PR 설명에 적는다.

## 개발 환경

- Windows + PowerShell, iPhone 1대, Mac 없음
- 명령어를 안내할 때는 어느 터미널(PowerShell)·어느 폴더에서 치는지 항상 적는다
- Apple 로그인, 기기 등록, 결제처럼 계정이 필요한 명령은 직접 실행하지 말고 순서를 정리해서 사람에게 넘긴다

## 브랜치·커밋

- `main`은 항상 동작하는 상태. 작업은 브랜치에서 하고 PR로 합친다
- 브랜치: `feature/<기능ID>-<짧은설명>` (예: `feature/GAME-03-fire`), 버그는 `fix/...`, 설정은 `chore/...`
- 커밋: `<type>(<기능ID 또는 범위>): 내용` (예: `feat(GAME-03): 발사 버튼 추가`, `chore(infra): redis healthcheck`)
  - type: feat, fix, refactor, test, docs, chore
- PR 설명에 관련 이슈(`Closes #번호`), 확인 방법, 스크린샷(앱이면)을 적는다

# backend/ (Kotlin + Spring Boot)

루트 `CLAUDE.md`를 먼저 읽는다. 이 파일은 서버 폴더 규칙이다.

## 패키지

`com.laserops` 아래에 모듈을 패키지로 나눈다. 나중에 `match`만 별도 서버로 뗄 수 있게, 모듈끼리는 서로의 내부 클래스 대신 서비스 인터페이스로만 부른다.

| 패키지 | 역할 |
| --- | --- |
| `auth` | 게스트·소셜 로그인, 토큰, 탈퇴 |
| `config` | 무기·적·스테이지 설정 배포와 버전 (`game_configs`) |
| `single` | 스토리 진행도, 랭킹 기록 제출·검증 |
| `room` | 방 생성, 4자리 코드·QR, 입장 (상태는 Redis) |
| `match` | 실시간 진행, **명중·수류탄 최종 판정**, 점수 (WebSocket). 입력은 `docs/contracts`의 ShotInput |
| `share` | 결과 카드, 공유 링크 |
| `common` | 에러 응답, 로깅, 시간(Clock) |

## 규칙

- 판정과 기록은 서버가 확정한다. 앱이 보낸 결과값(HP, 점수)을 그대로 믿지 않는다
- 시간은 `Clock` 빈을 주입해서 쓴다 (발사 시각 검증 테스트를 위해)
- 오래 남는 데이터는 PostgreSQL(Flyway로 스키마 관리), 게임 중에만 쓰는 데이터는 Redis
- 붙일 순서: `config` → `auth` → `single` → `room`/`match`

## 실행

로컬 DB·Redis는 `infra/docker-compose.yml`로 띄운다. 실행 방법은 루트 `README.md` 참고.

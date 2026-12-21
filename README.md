# LASER OPS

폰만 있으면 집이 전장이 되는 AR 레이저 태그 앱. 첫 출시 목표는 둘이서 내기하고 결과를 공유하는 1:1 대결이에요.

```
app/       React Native (Expo) + ViroReact
backend/   Kotlin + Spring Boot
infra/     로컬 PostgreSQL + Redis (docker-compose)
docs/      기획안 명세서, 화면 설계, 앱·서버 계약
```

원칙: **화면과 연출은 앱, 승패와 기록은 서버가 확정해요.** 자세한 규칙은 `CLAUDE.md`에 있어요.

---

## 개발 환경 (Windows + iPhone 1대 + Mac 없음)

iOS 앱은 Mac 없이 **EAS 클라우드 빌드**로 만들어서 iPhone에 설치해요. 설치한 개발 빌드가 Windows PC의 개발 서버(Metro)에 Wi-Fi로 붙어서, 코드를 고치면 바로 반영돼요.

### 1. 계정

| 계정 | 용도 |
| --- | --- |
| GitHub | 저장소, 이슈 |
| Expo (expo.dev) | EAS 클라우드 빌드 |
| Apple Developer Program (유료) | iPhone 실기기 설치용 기기 등록·서명. 무료 Apple ID로는 Mac 없이 설치가 안 돼요. 승인에 하루 이틀 걸릴 수 있어요 |

### 2. 설치

**PowerShell (관리자 권한)** 에서:

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id EclipseAdoptium.Temurin.21.JDK -e
wsl --install
```

재부팅한 뒤, **PowerShell (관리자 권한)** 에서:

```powershell
winget install --id Docker.DockerDesktop -e
```

IntelliJ IDEA는 JetBrains 사이트에서 받아요 (무료 버전으로 충분).

**PowerShell 새 창 (일반 권한)** 에서:

```powershell
npm install -g eas-cli
gh auth login
eas login
```

확인 (같은 창):

```powershell
git --version; gh --version; node -v; java -version; docker --version; docker compose version; eas --version
```

Docker Desktop은 한 번 실행해서 엔진이 켜져 있어야 `docker` 명령이 동작해요.

### 3. 저장소 받기

**PowerShell**, 작업 폴더(예: `C:\dev`)에서:

```powershell
git clone https://github.com/welikeWatermelon/LASER-OPS.git
cd LASER-OPS
```

---

## 로컬 DB·Redis 띄우기

**PowerShell**, `LASER-OPS\infra` 폴더에서:

```powershell
Copy-Item .env.example .env      # 처음 한 번 (생략하면 기본값 사용)
docker compose up -d
docker compose ps                # postgres, redis 둘 다 healthy 확인
```

끄기: 같은 폴더에서 `docker compose down` (데이터까지 지우려면 `docker compose down -v`)

| 서비스 | 주소 | 기본 계정 |
| --- | --- | --- |
| PostgreSQL | localhost:5432 / DB `laserops` | laserops / laserops |
| Redis | localhost:6379 | 없음 |

---

## 백엔드 실행

> 백엔드 세션에서 채울 예정이에요. (`GET /health` 확인 방법 포함)

---

## 앱 개발 빌드 (iPhone)

> 프론트 세션에서 채울 예정이에요. 큰 흐름은 아래와 같아요.

1. **PowerShell, `app` 폴더**: `eas device:create` → iPhone에서 링크를 열어 프로필 설치 (기기 등록)
2. **PowerShell, `app` 폴더**: `eas build --profile development --platform ios` (클라우드 빌드, 끝나면 설치 링크 나옴)
3. **iPhone**: 링크로 설치 → 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기 (iOS 16 이상)
4. **PowerShell, `app` 폴더**: `npx expo start --dev-client` → iPhone의 개발 빌드에서 접속
   - PC와 iPhone이 같은 Wi-Fi여야 해요
   - Windows 방화벽이 Node 허용을 물으면 허용 (8081 포트)
   - 그래도 안 붙으면 `npx expo start --dev-client --tunnel`

네이티브 설정(패키지 추가, app.json의 plugin 변경)이 바뀌었을 때만 2번을 다시 하고, JS 코드 변경은 4번만으로 바로 반영돼요.

---

## Claude Code로 작업하기

- **PowerShell, `LASER-OPS` 루트 폴더**에서 `claude`로 시작해요
- Claude Code는 루트 `CLAUDE.md`와 폴더별 `CLAUDE.md`, `docs/`를 기준으로 작업해요
- 작업 단위는 GitHub 이슈 하나, 브랜치 하나, PR 하나예요

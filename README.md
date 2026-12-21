# LASER OPS 앱

폰만 있으면 집이 전장이 되는 AR 레이저 태그 앱이에요. 첫 출시 목표는 둘이서 내기하고 결과를 공유하는 1:1 대결이에요.

- React Native (Expo) + ViroReact, TypeScript
- 서버: [LASER-OPS-server](https://github.com/welikeWatermelon/LASER-OPS-server)
- 원칙: **화면과 연출은 앱, 승패와 기록은 서버가 확정해요.** 자세한 규칙은 `CLAUDE.md`에 있어요.

---

## 개발 환경 (Windows + iPhone 1대 + Mac 없음)

iOS 앱은 Mac 없이 **EAS 클라우드 빌드**로 만들어서 iPhone에 설치해요. 설치한 개발 빌드가 Windows PC의 개발 서버(Metro)에 Wi-Fi로 붙어서, 코드를 고치면 바로 반영돼요.

### 계정

| 계정 | 용도 |
| --- | --- |
| GitHub | 저장소, 이슈 |
| Expo (expo.dev) | EAS 클라우드 빌드 |
| Apple Developer Program (유료) | iPhone 실기기 설치용 기기 등록·서명. 무료 Apple ID로는 Mac 없이 설치가 안 돼요. 승인에 하루 이틀 걸릴 수 있어요 |

### 설치

| 설치 | 확인 명령 |
| --- | --- |
| Git, GitHub CLI | `git --version`, `gh --version` |
| Node.js LTS | `node -v` |
| EAS CLI (`npm install -g eas-cli`) | `eas --version` |

로그인: `gh auth login`, `eas login`

UCRT64에서 `node: command not found`가 나오면 Windows PATH를 물려받지 않아서예요. Windows 사용자 환경 변수에 `MSYS2_PATH_TYPE=inherit`를 추가하고 터미널을 새로 열어요.

### 받기

서버 레포와 같은 폴더 옆에 받아두면 Claude Code가 양쪽을 같이 읽을 수 있어요.

**UCRT64 터미널**, `/c/projects/LASER` 폴더에서:

```bash
git clone https://github.com/welikeWatermelon/LASER-OPS.git
git clone https://github.com/welikeWatermelon/LASER-OPS-server.git
```

---

## 앱 개발 빌드 (iPhone)

Expo SDK 58 + ViroReact 3.5.1이에요 (근거는 `CLAUDE.md` "버전 기록"). ViroReact는 네이티브 모듈이라 **Expo Go로는 열리지 않고**, 아래 개발 빌드를 설치해야 해요. AR은 실기기에서만 돼요.

따로 적지 않은 명령은 모두 **UCRT64 터미널, `/c/projects/LASER/LASER-OPS` 폴더**에서 쳐요.

### 1. 처음 한 번: 준비

```bash
npm install
eas login              # Expo 계정
eas init               # Expo에 프로젝트 생성. app.json에 projectId가 추가되니 커밋해요
eas device:create      # 기기 등록. Apple Developer 계정으로 로그인하고 "Website"를 고르면 링크·QR이 나와요
```

**iPhone**에서 링크를 열어 프로필을 내려받고, 설정 → 일반 → VPN 및 기기 관리에서 설치해요.

번들 ID는 `app.json`의 `com.welikewatermelon.laserops`예요. 바꾸려면 첫 빌드 전에 바꿔요.

### 2. 빌드하고 설치

```bash
eas build --profile development --platform ios
```

- 인증서·프로비저닝 프로필을 만들지 물으면 EAS가 만들게(Yes) 하고, 1번에서 등록한 iPhone을 골라요
- 끝나면 나오는 링크나 QR을 **iPhone**에서 열어 설치해요
- **iPhone**: 설정 → 개인정보 보호 및 보안 → **개발자 모드**를 켜고 재시동해요 (iOS 16 이상, 앱을 설치한 뒤에 메뉴가 보여요)

### 3. 개발 서버에 붙이기

```bash
npx expo start --dev-client
```

**iPhone**에서 LASER OPS 앱을 열고 목록에 뜬 서버를 고르거나, 터미널의 QR을 카메라로 찍어요.

- PC와 iPhone이 같은 Wi-Fi여야 해요
- iPhone이 로컬 네트워크 권한을 물으면 허용해요
- Windows 방화벽이 Node 허용을 물으면 허용해요 (8081 포트)
- 그래도 안 붙으면 `npx expo start --dev-client --tunnel`

### 4. 화면 확인

1. 카메라 권한을 허용하면 AR 화면과 "폰을 천천히 옆으로 움직여 주세요"가 떠요. 폰으로 바닥을 비추며 움직여요
2. 바닥을 찾으면 안내가 사라지고 조준점·발사 버튼이 나와요. 폰을 수평으로 들면 약 3m 앞에 빨간 구가 있어요
3. 조준점을 구에 맞추고 발사하면 구가 사라지고, 2초 뒤 왼쪽이나 오른쪽 30~75도 방향에 다시 나와요
4. 왼쪽 위에 남은 탄창과 마지막 발사의 각도·거리·명중 여부가 나와요. 재장전은 아직 없어서 30발을 다 쓰면 앱을 다시 불러와요 (터미널에서 `r`)

### 언제 다시 빌드하나

| 바꾼 것 | 할 일 |
| --- | --- |
| JS·TS 코드, `src/config` | 3번만. 저장하면 바로 반영돼요 |
| 네이티브 패키지 추가, `app.json`의 plugin·권한·번들 ID·화면 방향, Expo SDK | 2번부터 다시 |
| 새 iPhone 추가 | `eas device:create` 후 2번부터 다시 |

### 코드 검사

```bash
npx tsc --noEmit    # 타입 검사
npm test            # 게임 코어 테스트
npx expo-doctor     # 패키지 버전·설정 점검
```

패키지는 `npm install` 대신 `npx expo install <이름>`으로 추가해야 SDK에 맞는 버전이 들어가요.

---

## Claude Code로 작업하기

**UCRT64 터미널**, `/c/projects/LASER/LASER-OPS` 폴더에서:

```bash
claude                                 # 앱만 볼 때
claude --add-dir ../LASER-OPS-server   # 서버 코드도 같이 읽어야 할 때
```

작업 단위는 GitHub 이슈 하나, 브랜치 하나, PR 하나예요.

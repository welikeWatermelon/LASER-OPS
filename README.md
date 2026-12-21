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

## iPhone에서 바로 확인하기 (Expo Go, 무료)

Apple Developer Program 없이도 **AR이 아닌 부분**(서버 연결, 게스트 계정, 게임 설정)은 iPhone에서 확인할 수 있어요. App Store의 **Expo Go** 앱을 써요.

1. **Expo 계정**: https://expo.dev 에서 무료 가입 (나중에 EAS 빌드에도 같은 계정을 써요)
2. **iPhone**: App Store에서 "Expo Go" 설치 → 앱 안에서 **같은 Expo 계정으로 로그인**
3. **PC 로그인** (터미널 아무 데서나, 한 번만): `npx expo login` → 확인은 `npx expo whoami`
   - PC와 iPhone 양쪽이 같은 계정으로 로그인돼 있지 않으면 "You need to be signed in to Expo Go and Expo CLI" 에러가 나요
4. **PC**: 서버 켜기 (서버 레포 README "서버 실행"), `.env`에 PC의 LAN IP를 **포트까지** 넣기 (아래 "3-1" 참고)
5. **PowerShell 또는 UCRT64, 반드시 앱 레포 루트(`C:\projects\LASER\LASER-OPS`)에서**:

   ```bash
   npm install              # 브랜치를 바꾸거나 pull 받은 뒤엔 한 번씩
   npx expo start --go      # .env를 바꿨으면 --clear를 붙여요
   ```
6. **iPhone**: 기본 카메라로 터미널의 QR을 찍으면 Expo Go에서 열려요 (PC와 같은 Wi-Fi)

첫 화면(홈)의 터미널 로그 줄에서 상태를 볼 수 있어요: `AGENT`(계정, 예: `게스트12345678`), `LINK`(서버 주소, 배포 빌드에서는 ONLINE/OFFLINE), `CONFIG`(게임 설정 버전·출처). 앱을 껐다 켜도 같은 게스트 닉네임이 나오면 토큰 저장·refresh가 제대로 되는 거예요. 개발 빌드에서는 홈 아래 `AR TEST` 버튼으로 ViroReact 시험 화면에 들어가요.

- Expo Go는 최신 Expo SDK 하나만 열 수 있어요. Expo Go가 SDK 58보다 새 버전만 지원하게 되면 그때는 SDK를 올리거나 개발 빌드로 확인해요
- AR 전투 화면은 Expo Go에 ViroReact가 없어서 안 열려요. 개발 빌드나 Android 에뮬레이터에서 확인해요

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

### 3-1. 게임 설정 서버 연결 (선택)

앱은 켜질 때 서버에서 무기·적 스탯(`GET /config/game`)을 받아 폰에 저장해요. 서버가 없거나 꺼져 있으면 저장본, 저장본도 없으면 앱 기본값으로 플레이해요 (`docs/contracts/game-config.md`).

1. PC에서 서버를 켜요 (서버 레포 README "서버 실행")
2. **PowerShell**에서 `ipconfig`로 PC의 Wi-Fi IPv4 주소를 확인해요 (예: `192.168.0.10`)
3. **UCRT64 터미널, `/c/projects/LASER/LASER-OPS`**에서:

   ```bash
   cp .env.example .env      # 열어서 EXPO_PUBLIC_API_BASE_URL의 IP를 2번 주소로 바꿔요 (:8080 포트까지)
   npx expo start --dev-client --clear
   ```

- `.env`를 바꾸면 개발 서버만 다시 켜면 돼요 (다시 빌드할 필요 없음)
- 연결이 안 되면 먼저 **iPhone Safari**에서 `http://<PC IP>:8080/health`를 앞뒤 전부 입력해 보세요. `{"status":"UP",...}`가 보이면 서버는 정상이고 `.env`를 다시 확인하면 돼요 (`http://`나 `:8080`이 빠지면 다른 포트로 가요)
- Safari에서도 안 열리면 Windows 방화벽에서 8080 포트(Java)를 허용해요. 붙지 않아도 게임은 기본값으로 돌아가요
- `--tunnel`로 붙은 경우엔 iPhone이 PC의 LAN IP에 닿지 않을 수 있어요. 같은 Wi-Fi에서 확인해요
- 설정 저장에 `@react-native-async-storage/async-storage`, 계정 토큰 저장에 `expo-secure-store`(둘 다 네이티브 패키지)를 써요. 이 패키지들이 들어가기 전에 만든 개발 빌드가 있다면 **2번부터 다시 빌드**해야 해요. 안 그러면 앱이 켜지자마자 멈춰요
- `.env`는 PC의 개발 서버(Metro)만 읽어요. 나중에 EAS에서 JS까지 넣어 빌드(preview·출시)할 때는 `eas.json`이나 EAS 환경변수에 주소를 따로 넣고, 서버는 https여야 해요

### 4. 화면 확인

1. 카메라 권한을 허용하면 AR 화면과 "폰을 천천히 옆으로 움직여 주세요"가 떠요. 폰으로 바닥을 비추며 움직여요
2. 바닥을 찾으면 안내가 사라지고 조준점·발사 버튼이 나와요. 폰을 수평으로 들면 약 3m 앞에 빨간 구가 있어요
3. 조준점을 구에 맞추고 발사하면 구가 사라지고, 2초 뒤 왼쪽이나 오른쪽 30~75도 방향에 다시 나와요
4. 왼쪽 위 첫 줄에 쓰는 설정이 나와요: `설정 v1 · 서버`(서버에서 받음), `· 저장본`(오프라인), `v0 · 기본값`(처음부터 오프라인)
5. 그 아래 남은 탄창과 마지막 발사의 각도·거리·명중 여부가 나와요. 재장전은 아직 없어서 30발을 다 쓰면 앱을 다시 불러와요 (터미널에서 `r`)

### 언제 다시 빌드하나

| 바꾼 것 | 할 일 |
| --- | --- |
| JS·TS 코드, `src/config`, `.env` | 3번만. 저장하면 바로 반영돼요 (`.env`는 개발 서버 재시작) |
| 네이티브 패키지 추가, `app.json`의 plugin·권한·번들 ID·화면 방향, Expo SDK | 2번부터 다시 |
| 새 iPhone 추가 | `eas device:create` 후 2번부터 다시 |

### 코드 검사

```bash
npx tsc --noEmit    # 타입 검사
npm test            # 게임 코어·설정·세션 테스트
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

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

### 받기

서버 레포와 같은 폴더 옆에 받아두면 Claude Code가 양쪽을 같이 읽을 수 있어요.

**UCRT64 터미널**, `/c/projects/LASER` 폴더에서:

```bash
git clone https://github.com/welikeWatermelon/LASER-OPS.git
git clone https://github.com/welikeWatermelon/LASER-OPS-server.git
```

---

## 앱 개발 빌드 (iPhone)

> 첫 세팅 세션에서 실제 내용으로 채울 예정이에요. 큰 흐름은 아래와 같아요.

1. **UCRT64 터미널, `/c/projects/LASER/LASER-OPS`**: `eas device:create` → iPhone에서 링크를 열어 프로필 설치 (기기 등록)
2. **같은 터미널·폴더**: `eas build --profile development --platform ios` (클라우드 빌드, 끝나면 설치 링크가 나와요)
3. **iPhone**: 링크로 설치 → 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기 (iOS 16 이상)
4. **같은 터미널·폴더**: `npx expo start --dev-client` → iPhone의 개발 빌드에서 접속
   - PC와 iPhone이 같은 Wi-Fi여야 해요
   - Windows 방화벽이 Node 허용을 물으면 허용 (8081 포트)
   - 그래도 안 붙으면 `npx expo start --dev-client --tunnel`

네이티브 설정(패키지 추가, app.json의 plugin 변경)이 바뀌었을 때만 2번을 다시 하고, JS 코드 변경은 4번만으로 바로 반영돼요.

---

## Claude Code로 작업하기

**UCRT64 터미널**, `/c/projects/LASER/LASER-OPS` 폴더에서:

```bash
claude                                 # 앱만 볼 때
claude --add-dir ../LASER-OPS-server   # 서버 코드도 같이 읽어야 할 때
```

작업 단위는 GitHub 이슈 하나, 브랜치 하나, PR 하나예요.

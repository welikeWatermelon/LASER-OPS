#!/usr/bin/env bash
# 전투 HUD 한글 글꼴을 쓰는 글자만 남겨 만든다 (원본 Noto Sans KR 한 굵기 6MB → 약 30KB).
# 필요: Python fonttools (pip install fonttools). 원본 글꼴(54MB)은 의존성에 넣지 않고, 없으면 여기서 저장 없이 받는다
# 라이선스: SIL Open Font License 1.1 (assets/fonts/OFL-NotoSansKR.txt). 글자만 남긴 파일도 같은 라이선스로 함께 배포한다
# 실행: npm run make:hud-font  (레포 루트에서)
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/hud-font-chars.js
SRC=node_modules/@expo-google-fonts/noto-sans-kr
[ -d "$SRC" ] || npm install --no-save @expo-google-fonts/noto-sans-kr@0.4
# 영문·숫자·문장부호도 남긴다 ("웨이브 2/3"처럼 한 줄에 섞이므로)
LATIN="U+0020-007E,U+00B7,U+00D7,U+2014,U+2026"
for w in 600SemiBold 700Bold; do
  pyftsubset "$SRC/$w/NotoSansKR_$w.ttf" \
    --text-file=assets/fonts/hud-hangul.txt --unicodes="$LATIN" \
    --layout-features=kern --no-hinting \
    --output-file="assets/fonts/NotoSansKR-HUD-$w.ttf"
done
ls -l assets/fonts/*.ttf

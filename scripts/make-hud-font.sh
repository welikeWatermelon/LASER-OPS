#!/usr/bin/env bash
# 전투 HUD 한글 글꼴을 쓰는 글자만 남겨 만든다 (원본 Noto Sans KR 한 굵기 6MB → 약 30KB).
# 필요: Python fonttools (pip install fonttools). 원본 글꼴(54MB)은 의존성에 넣지 않고, 없으면 여기서 저장 없이 받는다
# 라이선스: SIL Open Font License 1.1 (assets/fonts/OFL-NotoSansKR.txt). 글자만 남긴 파일도 같은 라이선스로 함께 배포한다
# 실행: npm run make:hud-font  (레포 루트에서)
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/hud-font-chars.js
SRC=node_modules/@expo-google-fonts/noto-sans-kr
[ -d "$SRC" ] || npm install --no-save @expo-google-fonts/noto-sans-kr@0.4.4
# 영문·숫자·문장부호도 남긴다 ("웨이브 2/3"처럼 한 줄에 섞이므로)
LATIN="U+0020-007E,U+00B7,U+00D7,U+2014,U+2026"
for w in 600SemiBold 700Bold; do
  pyftsubset "$SRC/$w/NotoSansKR_$w.ttf" \
    --text-file=assets/fonts/hud-hangul.txt --unicodes="$LATIN" \
    --layout-features=kern --no-hinting \
    --name-IDs=0,1,2,3,4,5,6,13,14,16,17 \
    --output-file="assets/fonts/NotoSansKR-HUD-$w.ttf"
done
# 이름을 바꾼다: 원본 Noto Sans KR과 이름(PostScript 이름)이 겹치면 iOS가 먼저 등록된 파일을 계속 써서,
# 나중에 전체 글꼴을 불러와도 이 114자 파일로 그려질 수 있다. 라이선스(name 13·14)는 남긴다.
# OFL 예약 글꼴 이름은 'Source'뿐이라 'Noto Sans KR HUD'는 쓸 수 있다
python3 - <<'PY'
from fontTools.ttLib import TTFont
for w, style, ps in [("600SemiBold", "SemiBold", "NotoSansKR-HUD-SemiBold"), ("700Bold", "Bold", "NotoSansKR-HUD-Bold")]:
    path = f"assets/fonts/NotoSansKR-HUD-{w}.ttf"
    f = TTFont(path)
    name = f["name"]
    family = "Noto Sans KR HUD" if style == "Bold" else "Noto Sans KR HUD SemiBold"
    for rec in list(name.names):
        if rec.nameID == 1: rec.string = family
        elif rec.nameID == 3: rec.string = f"{ps};subset"
        elif rec.nameID == 4: rec.string = f"Noto Sans KR HUD {style}"
        elif rec.nameID == 6: rec.string = ps
        elif rec.nameID == 16: rec.string = "Noto Sans KR HUD"
    f.save(path)
    print(path, name.getDebugName(1), "/", name.getDebugName(6), "/ 라이선스", bool(name.getDebugName(13)))
PY
ls -l assets/fonts/*.ttf

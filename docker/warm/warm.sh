#!/bin/sh
# D-213：公開先（Vercel）の画面と窓口を4分おきに呼び、処理が止まらないようにする。
# Vercel の処理はしばらく呼ばれないと止まり、次に開いた人が起動し直しを約1秒待つ（5分前後から止まる）。
# Railway で常に動かす。呼ぶ先は WARM_URLS（空白で区切る）、間隔は WARM_INTERVAL_SECONDS（既定 240 秒）。
set -u

: "${WARM_URLS:?WARM_URLS がありません}"
interval="${WARM_INTERVAL_SECONDS:-240}"

# 作り直し・停止の合図（TERM）を受けたら、待ちの途中でもすぐ終わる
trap 'exit 0' TERM INT

while true; do
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  for url in $WARM_URLS; do
    # 失敗しても止めない（つながらないときは 000 と出る）。起動し直しは秒数が長いことで分かる。
    # ログインの情報は付けないので、Laravel に本人の情報を問い合わせることはない（D-80）
    result="$(curl -s -o /dev/null -m 30 -A mochikore-warm -w '%{http_code} %{time_total}s' "$url" || true)"
    line="$line ${url#*://*/} $result"
  done
  echo "$line"
  sleep "$interval" &
  wait $!
done

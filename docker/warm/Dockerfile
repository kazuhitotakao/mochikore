# D-213：公開先の画面と窓口を数分おきに呼ぶだけの小さな入れ物（Railway で常に動かす）
FROM alpine:3.22
RUN apk add --no-cache curl
COPY --chmod=0755 warm.sh /usr/local/bin/mochikore-warm
USER nobody
ENTRYPOINT ["/usr/local/bin/mochikore-warm"]

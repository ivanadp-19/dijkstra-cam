# 1) La página (React) se construye con Node
FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# 2) El servidor (Python + Chrome para el relay de video)
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 curl && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir pypetkitapi==1.31.2 playwright==1.66.0 && playwright install --with-deps chrome
# SDK oficial de Agora: se baja al construir y se verifica que sea exactamente esta versión
RUN curl -fsSLo AgoraRTC_N-4.24.0.js https://download.agora.io/sdk/release/AgoraRTC_N-4.24.0.js \
 && [ "$(openssl dgst -sha384 -binary AgoraRTC_N-4.24.0.js | openssl base64 -A)" = "esPXY1puO5R4B+EOGrljUrSMdEV8DDEvv/yAmdhd8HTTOHGcoVgxj4em53wke60X" ]
COPY app.py dijkstra.jp[g] ./
COPY --from=web /web/dist web/dist
CMD ["python", "app.py"]

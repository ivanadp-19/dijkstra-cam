FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 curl && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir pypetkitapi==1.31.2 playwright==1.66.0 && playwright install --with-deps chrome
# SDK oficial de Agora: se baja al construir y se verifica que sea exactamente esta versión
RUN curl -fsSLo AgoraRTC_N-4.24.0.js https://download.agora.io/sdk/release/AgoraRTC_N-4.24.0.js \
 && [ "$(openssl dgst -sha384 -binary AgoraRTC_N-4.24.0.js | openssl base64 -A)" = "esPXY1puO5R4B+EOGrljUrSMdEV8DDEvv/yAmdhd8HTTOHGcoVgxj4em53wke60X" ]
COPY app.py dijkstra.jp[g] ./
CMD ["python", "app.py"]

#!/bin/zsh
# Arranca la app en tu compu contra tu comedero real. Pide tus datos aquí; no se guardan en ningún archivo.
# Necesita: pip install pypetkitapi==1.31.2 playwright==1.66.0 y Google Chrome instalado.
read "PETKIT_USER?Correo de la cuenta PetKit: "
read -s "PETKIT_PASS?Contraseña (no se ve al escribir): "; echo
read "PETKIT_REGION?Código de país de la cuenta (ej. MX, US, ES): "
read "SOLTAR?¿Soltar comida de verdad? (s/N): "
[[ -f AgoraRTC_N-4.24.0.js ]] || curl -fsSLO https://download.agora.io/sdk/release/AgoraRTC_N-4.24.0.js
export PETKIT_USER PETKIT_PASS PETKIT_REGION DATA_DIR="$(mktemp -d)" PORT=8770
[[ "$SOLTAR" == s ]] || export NO_FOOD=1
echo "Abre http://localhost:8770/"
exec python3 app.py

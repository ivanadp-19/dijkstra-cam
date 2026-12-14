# dijkstra cam 🐱

Página web pública para darle de comer a un gato con un comedero **PetKit YumShare** (probado con el D4H) y verlo en vivo, sin sonido, mientras come.

- **Botón "Darle de comer":** suelta una porción real (10 g por defecto).
- **Tickets semanales:** todos comparten 14 tickets por semana, que se renuevan el lunes. Entre una comida y otra hay que esperar 3 horas.
- **En vivo para todos:** durante 3 minutos todos ven la cámara, sin audio. Un Chrome sin ventana en el servidor se conecta a la cámara una sola vez y reparte el video como MJPEG, así que no importa cuántas personas lo estén viendo.
- **Álbum:** cada comida se graba sola en video. Durante el en vivo, cualquiera puede tomar fotos, que también se guardan en el álbum.
- **No necesita la suscripción Care+.**
- **El show** tiene una marquesina de neón inspirada en Radio City. Al empezar una transmisión, los focos recorren el marco. Detrás se ve Manhattan de noche, con el puente de Brooklyn y un ferry que cruza el East River. La opción de movimiento reducido del dispositivo deja el paisaje y los focos quietos. Los "Momentos del show" (videos y fotos) están en la misma página. En "Fuera del aire" se muestra a Dijkstra animado en 3D sobre el equipo de sonido. El botón de ampliar permite girarlo y ver un primer plano. Si pones una foto como `dijkstra.jpg` junto a `app.py`, podrás alternar entre la foto y el modelo. Toca la pata para chocar los cinco, el lomo para acariciarlo, la oreja para llamar su atención, la nariz para que se lama o el estéreo para que baile. Los controles de juego también funcionan con teclado y no activan el comedero. En el modo de movimiento reducido los gestos se muestran como poses fijas. En dispositivos sin WebGL se muestra una imagen del modelo.

> Proyecto no oficial, sin relación con PetKit ni Agora. Usa la API no oficial [pypetkitapi](https://github.com/Jezza34000/py-petkit-api) y el App ID de Agora publicado en la integración de Home Assistant [homeassistant_petkit](https://github.com/Jezza34000/homeassistant_petkit).

## Desplegar (Railway u otro servicio con Docker)

1. Despliega este repo. Se construye con el `Dockerfile`.
2. Monta un volumen en `/data` y pon `DATA_DIR=/data`.
3. Define las variables de entorno:

| Variable | Qué es | Por defecto |
|---|---|---|
| `PETKIT_USER` / `PETKIT_PASS` | Correo y contraseña de tu cuenta PetKit | — |
| `PETKIT_REGION` | País de la cuenta (`MX`, `US`, `ES`…) | `MX` |
| `TZ` | Zona horaria | `America/Mexico_City` |
| `TICKETS_PER_WEEK` | Tickets por semana, para todos juntos | `14` |
| `FEED_AMOUNT` | Gramos por comida | `10` |
| `COOLDOWN_HOURS` | Espera mínima entre comidas | `3` |
| `LIVE_MINUTES` | Minutos de en vivo | `3` |
| `RELAY_FPS` | Imágenes por segundo del en vivo | `8` |
| `ALBUM_VIDEOS` / `ALBUM_FOTOS` | Cuántos se guardan antes de borrar los más viejos | `40` / `300` |
| `NO_FOOD=1` | Prende la cámara pero no suelta comida (para probar) | — |
| `FAKE_PETKIT=1` | No toca el comedero; usa video de prueba | — |

## Cómo está hecho

- `app.py`: servidor en Python (aiohttp). Habla con el comedero (pypetkitapi), reparte el en vivo con un Chrome sin ventana (Playwright + Agora), graba el álbum y da la API (`/api/state`, `/api/feed`, `/foto`).
- `web/`: la página, en React con Vite. La marquesina está en `web/src/Marquee.jsx` y el panorama adaptable en `web/public/skyline.svg`. El modelo de Three.js está en `web/src/cat/` y se carga desde `web/src/dijkstra.js`. Los gestos y la secuencia aleatoria de descanso se definen en `web/src/gestures.js`.
- `Dockerfile`: construye la página con Node y la sirve desde Python.

## Probar en tu compu

```bash
pip install pypetkitapi==1.31.2 playwright==1.66.0
FAKE_PETKIT=1 python3 app.py     # servidor con video de prueba, sin comedero (puerto 8080)
cd web && npm install && npm run dev   # la página en http://localhost:5173, con recarga al guardar
python3 test_app.py              # pruebas de tickets y espera
```

Para servir la página desde Python (como en producción): `cd web && npm run build`. Para el en vivo y el álbum hace falta Google Chrome. Con `FAKE_PETKIT=1`, baja antes el SDK de Agora: `curl -fsSLO https://download.agora.io/sdk/release/AgoraRTC_N-4.24.0.js` (`probar.sh` lo baja solo).

## Licencia

MIT

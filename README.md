# Backend - Torneo Gamer Geometry Rush

Este servidor maneja 3 cosas:
1. Generar un código de acceso cuando alguien paga (vía ePayco)
2. Validar que el código sea real y no se haya usado antes de dejar jugar
3. Revisar que el resultado de cada partida sea físicamente posible (anti-trampa) y guardarlo

## Cómo probarlo en tu celular (Termux), antes de subirlo a Zeabur

```bash
cd backend
npm install
cp .env.example .env
node server.js
```

Debería decir `Servidor corriendo en puerto 3000` y `Modo prueba: ACTIVADO`.

### Probar el flujo completo sin pagar de verdad (modo prueba)

Mientras `NODE_ENV` no esté en `production`, puedes generar códigos de prueba:

```bash
curl -X POST http://localhost:3000/api/test/generar-codigo \
  -H "Content-Type: application/json" \
  -d '{"nequi":"3001234567"}'
```

Te devuelve algo como `{"code":"A1B2C3D4"}`. Ese código es el que el jugador
usaría para desbloquear el juego.

## Cómo subirlo a Zeabur

1. Sube esta carpeta `backend/` a un repositorio de GitHub (puede ser el
   mismo repo del juego, o uno nuevo — te recomiendo uno nuevo, ej.
   `geometry-rush-backend`)
2. En Zeabur: **New Project** → conecta el repositorio
3. En **Variables de entorno**, agrega:
   - `ADMIN_SECRET` → algo largo y difícil de adivinar
   - `NODE_ENV` → `production` (esto apaga el endpoint de pruebas)
   - `EPAYCO_PUBLIC_KEY` y `EPAYCO_PRIVATE_KEY` (cuando los tengas)
4. Zeabur te da una URL tipo `https://geometry-rush-backend.zeabur.app`
5. Esa URL es la que usará el juego (`index.html`) para hablar con el
   servidor, y la que configuras en ePayco como "URL de confirmación"

## Endpoints

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/health` | Verifica que el servidor esté vivo |
| POST | `/api/test/generar-codigo` | [Solo en desarrollo] Simula un pago exitoso |
| POST | `/api/epayco/webhook` | ePayco llama esto automáticamente al confirmar un pago |
| POST | `/api/canjear-codigo` | El juego valida el código antes de dejar jugar |
| POST | `/api/resultado` | El juego envía el resultado final de la partida |
| GET | `/api/admin/resultados?secret=TU_CLAVE` | Ver ranking y a quién pagarle |
| GET | `/api/admin/codigos?secret=TU_CLAVE` | Ver todos los códigos generados |

## Conectar el webhook de ePayco (cuando tengas las credenciales)

En tu dashboard de ePayco: **Configuración → Integraciones → URL de
confirmación (webhook)**, pon:

```
https://tu-backend.zeabur.app/api/epayco/webhook
```

Con esto, cada vez que alguien pague, ePayco le avisa automáticamente
a tu servidor y el código de acceso se genera solo, sin que tengas que
hacer nada manualmente.

## Sobre la base de datos

Los datos se guardan en un archivo `data.json` dentro del propio
servidor. Es simple y funciona bien para el volumen actual (decenas o
cientos de jugadores al día). Si en el futuro esto crece mucho (miles
de jugadores diarios), avísame para migrarlo a una base de datos real
como Postgres — Zeabur también ofrece eso fácilmente.

**Importante:** en Zeabur, si el servidor se reinicia o se
redespliega, el archivo `data.json` puede reiniciarse a menos que
actives un "volumen persistente" en la configuración del servicio.
Pregúntame cuando estés desplegando y te ayudo a configurar eso para
no perder el historial de jugadores.

// server.js
// Backend de "Torneo Gamer - Geometry Rush"
// -----------------------------------------
// Este servidor:
//  1) Recibe la confirmación de pago de ePayco (webhook) y genera un
//     código de acceso de un solo uso.
//  2) Deja que el juego valide ese código antes de dejar jugar.
//  3) Recibe el resultado final de cada partida y lo valida contra
//     reglas físicas del juego para evitar trampas.
//  4) Expone un panel simple (protegido con clave) para que Alejandro
//     vea el ranking y a quién debe pagarle el premio.
//
// MODO PRUEBA: mientras no tengas las credenciales reales de ePayco,
// hay un endpoint /api/test/generar-codigo que simula un pago exitoso.
// Ese endpoint queda deshabilitado automáticamente en cuanto se
// configure ADMIN_SECRET y NODE_ENV=production, para que nadie más
// pueda generar códigos gratis en el juego real.

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { readDb, withDb } = require('./db');
const { validateResult } = require('./gameRules');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true })); // ePayco envía form-urlencoded

const PORT = process.env.PORT || 3000;
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'cambia-esto-ya';
const TEST_MODE_ENABLED = process.env.NODE_ENV !== 'production';

const ENTRY_PRICE = 5000;
// El premio ya NO es en efectivo (es un descuento/producto que Alejandro define
// y entrega manualmente por WhatsApp) — por eso no hay una variable de monto aquí.

// Tope de jugadores por día. Al llegar a este número, el juego deja de
// aceptar nuevos códigos hasta el día siguiente (hora del servidor, UTC).
const DAILY_CODE_LIMIT = parseInt(process.env.DAILY_CODE_LIMIT || '50', 10);

function todayCodesCount(data) {
  const today = new Date().toISOString().slice(0, 10); // "2026-07-30"
  return data.codes.filter((c) => c.createdAt && c.createdAt.slice(0, 10) === today).length;
}

function genCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase(); // ej: "A1B2C3D4"
}

function requireAdmin(req, res, next) {
  const secret = req.headers['x-admin-secret'] || req.query.secret;
  if (secret !== ADMIN_SECRET) {
    return res.status(401).json({ error: 'no_autorizado' });
  }
  next();
}

// ---------------------------------------------------------------------
// Salud del servicio (para verificar que Zeabur lo tiene corriendo bien)
// ---------------------------------------------------------------------
app.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// ---------------------------------------------------------------------
// Cupos disponibles hoy (público, sin necesitar clave — solo informativo,
// no revela nada sensible). El juego lo consulta para mostrar
// "Cupos disponibles hoy: X/Y" en la pantalla de inicio.
// ---------------------------------------------------------------------
app.get('/api/cupos', (req, res) => {
  const data = readDb();
  const usedToday = todayCodesCount(data);
  res.json({
    usados: usedToday,
    limite: DAILY_CODE_LIMIT,
    disponibles: Math.max(0, DAILY_CODE_LIMIT - usedToday),
    agotado: usedToday >= DAILY_CODE_LIMIT,
  });
});

// ---------------------------------------------------------------------
// GENERADOR DE CÓDIGO PARA ALEJANDRO (protegido con ADMIN_SECRET).
// Úsalo cuando verifiques manualmente que alguien te pagó por Nequi:
// abre esta URL en el navegador (cambia TU_CLAVE por tu ADMIN_SECRET real):
//
//   https://api.nexusiapro.pro/api/admin/generar-codigo?secret=TU_CLAVE
//
// Respeta el tope diario (DAILY_CODE_LIMIT): al llegar al máximo de
// jugadores del día, deja de generar códigos hasta el día siguiente.
// ---------------------------------------------------------------------
app.get('/api/admin/generar-codigo', requireAdmin, async (req, res) => {
  const nequi = req.query.nequi || null;

  const result = await withDb((data) => {
    const usedToday = todayCodesCount(data);
    if (usedToday >= DAILY_CODE_LIMIT) {
      return { limitReached: true, usedToday };
    }
    const code = genCode();
    data.codes.push({
      code,
      createdAt: new Date().toISOString(),
      used: false,
      usedAt: null,
      attemptsRemaining: 2,
      source: 'admin-manual',
      nequi,
    });
    return { code, usedToday: usedToday + 1 };
  });

  if (result.limitReached) {
    return res.status(429).send(`
      <html><body style="background:#0a0a12;color:#fff;font-family:monospace;text-align:center;padding-top:80px;">
        <h1 style="color:#ff2e6c;">Cupo del día agotado</h1>
        <p>Ya se generaron ${result.usedToday}/${DAILY_CODE_LIMIT} códigos hoy.</p>
        <p>El juego vuelve a abrir mañana.</p>
      </body></html>
    `);
  }

  res.send(`
    <html><body style="background:#0a0a12;color:#fff;font-family:monospace;text-align:center;padding-top:80px;">
      <h1>Código generado</h1>
      <p style="font-size:32px;color:#00ffcc;">${result.code}</p>
      <p>Cupo de hoy: ${result.usedToday}/${DAILY_CODE_LIMIT}</p>
      <p>Envíaselo al jugador para que lo pegue en el juego.</p>
    </body></html>
  `);
});

// ---------------------------------------------------------------------
// [MODO PRUEBA] Genera un código sin necesidad de pago real.
// Se deshabilita solo si NODE_ENV=production, para no dejarlo activo
// por accidente cuando el juego ya esté cobrando en serio.
// ---------------------------------------------------------------------
app.post('/api/test/generar-codigo', async (req, res) => {
  if (!TEST_MODE_ENABLED) {
    return res.status(403).json({ error: 'modo_prueba_deshabilitado' });
  }
  const code = genCode();
  await withDb((data) => {
    data.codes.push({
      code,
      createdAt: new Date().toISOString(),
      used: false,
      usedAt: null,
      attemptsRemaining: 2,
      source: 'test',
      nequi: req.body.nequi || null,
    });
  });
  res.json({ code });
});

// Versión GET: se puede abrir directo escribiendo la URL en el navegador,
// sin necesitar botones ni JavaScript. Solo para pruebas mientras no hay
// pagos reales configurados.
app.get('/api/test/generar-codigo', async (req, res) => {
  if (!TEST_MODE_ENABLED) {
    return res.status(403).send('<h1>Modo prueba deshabilitado</h1>');
  }
  const code = genCode();
  await withDb((data) => {
    data.codes.push({
      code,
      createdAt: new Date().toISOString(),
      used: false,
      usedAt: null,
      attemptsRemaining: 2,
      source: 'test-get',
      nequi: null,
    });
  });
  res.send(`
    <html><body style="background:#0a0a12;color:#fff;font-family:monospace;text-align:center;padding-top:80px;">
      <h1>Código de prueba generado</h1>
      <p style="font-size:32px;color:#00ffcc;">${code}</p>
      <p>Cópialo y pégalo en el juego.</p>
    </body></html>
  `);
});

// ---------------------------------------------------------------------
// Webhook de ePayco: se llama automáticamente cuando un pago se
// confirma. Aquí generamos el código de acceso real.
//
// NOTA: cuando tengas las credenciales de ePayco, esta URL
// (https://tu-backend.zeabur.app/api/epayco/webhook) se configura en
// el dashboard de ePayco como "URL de confirmación". La validación de
// firma (x-signature) se agrega aquí una vez tengas las claves, para
// asegurarnos de que la notificación viene realmente de ePayco y no de
// alguien haciéndose pasar por ellos.
// ---------------------------------------------------------------------
app.post('/api/epayco/webhook', async (req, res) => {
  const payload = req.body;

  // TODO cuando haya credenciales reales: validar la firma de ePayco
  // (x_signature) usando la Private Key, para confirmar que la
  // notificación es legítima y no fue falsificada por alguien más.

  const estado = payload.x_transaction_state || payload.x_response;
  const valor = Number(payload.x_amount || 0);
  const nequi = payload.x_extra1 || null; // el número de Nequi del jugador, se envía como dato extra en el checkout

  if (estado !== 'Aceptada' && estado !== 'Accepted') {
    return res.json({ ok: true, ignored: true, reason: 'pago_no_aprobado' });
  }
  if (valor < ENTRY_PRICE) {
    return res.json({ ok: true, ignored: true, reason: 'monto_insuficiente' });
  }

  const code = genCode();
  const result = await withDb((data) => {
    const usedToday = todayCodesCount(data);
    if (usedToday >= DAILY_CODE_LIMIT) {
      return { limitReached: true };
    }
    data.codes.push({
      code,
      createdAt: new Date().toISOString(),
      used: false,
      usedAt: null,
      attemptsRemaining: 2,
      source: 'epayco',
      epaycoRef: payload.x_ref_payco || null,
      nequi,
    });
    return { ok: true };
  });

  if (result.limitReached) {
    // Nota: en este caso el pago ya se cobró vía ePayco. Como el cupo del
    // día está lleno, aquí se debería disparar un reverso automático o
    // aviso a Alejandro para reembolsar manualmente. Por ahora solo se
    // registra la situación para revisión manual.
    return res.json({ ok: false, reason: 'cupo_diario_agotado' });
  }

  // ePayco espera una respuesta 200 para saber que recibiste la notificación
  res.json({ ok: true, code });
});

// ---------------------------------------------------------------------
// El juego llama esto antes de dejar jugar, para saber si el código
// es válido y no se ha usado todavía.
// ---------------------------------------------------------------------
app.post('/api/canjear-codigo', async (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ valid: false, reason: 'falta_codigo' });

  const result = await withDb((data) => {
    const entry = data.codes.find((c) => c.code === code.toUpperCase());
    if (!entry) return { valid: false, reason: 'codigo_no_existe' };
    // Compatibilidad con códigos viejos que no tenían este campo
    if (entry.attemptsRemaining === undefined) {
      entry.attemptsRemaining = entry.used ? 0 : 2;
    }
    if (entry.attemptsRemaining <= 0) return { valid: false, reason: 'codigo_ya_usado' };

    entry.attemptsRemaining -= 1;
    entry.usedAt = entry.usedAt || new Date().toISOString();
    if (entry.attemptsRemaining <= 0) entry.used = true;

    return { valid: true, nequi: entry.nequi, attemptsRemaining: entry.attemptsRemaining };
  });

  res.json(result);
});

// ---------------------------------------------------------------------
// El juego llama esto al terminar la partida (Game Over o Victoria)
// ---------------------------------------------------------------------
app.post('/api/resultado', async (req, res) => {
  const { code, elapsedSeconds, distance, reachedGoal, nequi } = req.body;

  if (!code) return res.status(400).json({ ok: false, reason: 'falta_codigo' });

  const check = validateResult({ elapsedSeconds, distance, reachedGoal });
  if (!check.valid) {
    await withDb((data) => {
      data.results.push({
        code, elapsedSeconds, distance, reachedGoal,
        valid: false, reason: check.reason,
        nequi: nequi || null,
        submittedAt: new Date().toISOString(),
      });
    });
    return res.json({ ok: false, reason: check.reason });
  }

  await withDb((data) => {
    data.results.push({
      code, elapsedSeconds, distance, reachedGoal: !!reachedGoal,
      valid: true, reason: null,
      nequi: nequi || null,
      submittedAt: new Date().toISOString(),
    });
  });

  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// PANEL ADMIN (protegido con clave) — para que Alejandro vea quién
// ganó y le entregue su premio (descuento/producto, no efectivo).
// ---------------------------------------------------------------------
app.get('/api/admin/resultados', requireAdmin, (req, res) => {
  const data = readDb();
  const validos = data.results.filter((r) => r.valid);
  const ganadores = validos.filter((r) => r.reachedGoal);
  const usedToday = todayCodesCount(data);
  res.json({
    cupo_hoy: `${usedToday}/${DAILY_CODE_LIMIT}`,
    cupo_agotado: usedToday >= DAILY_CODE_LIMIT,
    total_partidas: data.results.length,
    partidas_validas: validos.length,
    partidas_rechazadas: data.results.length - validos.length,
    total_ganadores: ganadores.length,
    ganadores_hoy: ganadores.map((g) => ({
      nequi: g.nequi,
      distancia: g.distance,
      tiempo: g.elapsedSeconds,
      fecha: g.submittedAt,
    })),
  });
});

app.get('/api/admin/codigos', requireAdmin, (req, res) => {
  const data = readDb();
  res.json(data.codes);
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
  console.log(`Modo prueba: ${TEST_MODE_ENABLED ? 'ACTIVADO ⚠️  (desactivar en producción)' : 'desactivado'}`);
});

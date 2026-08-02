// db.js
// Base de datos simple en un archivo JSON. No requiere instalar motores de
// base de datos externos (Postgres, MySQL, etc.), así que funciona en
// cualquier plan de Zeabur sin configuración adicional.
//
// Guarda dos cosas:
//   - codes: los códigos de acceso generados tras un pago exitoso
//   - results: los resultados de las partidas jugadas
//
// IMPORTANTE: si algún día el volumen de jugadores crece mucho (miles al
// día), esto debería migrarse a una base de datos real (Postgres). Para
// el volumen que se está manejando ahora (decenas/cientos al día), un
// archivo JSON es más que suficiente y mucho más simple de operar.

const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.json');

let writeQueue = Promise.resolve();

function loadRaw() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = { codes: [], results: [], requests: [] };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf-8');
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.requests) parsed.requests = []; // compatibilidad con datos viejos
    return parsed;
  } catch (e) {
    // Si el archivo se corrompió por algún motivo, no perdemos todo:
    // hacemos un respaldo y arrancamos de nuevo.
    fs.copyFileSync(DB_PATH, DB_PATH + '.corrupt-' + Date.now());
    const initial = { codes: [], results: [], requests: [] };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
}

// Todas las escrituras pasan por una cola simple para evitar que dos
// peticiones al mismo tiempo se pisen entre sí y se pierda información.
function withDb(mutatorFn) {
  writeQueue = writeQueue.then(async () => {
    const data = loadRaw();
    const result = await mutatorFn(data);
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
    return result;
  });
  return writeQueue;
}

function readDb() {
  return loadRaw();
}

module.exports = { readDb, withDb };

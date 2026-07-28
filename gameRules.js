// gameRules.js
// Estas reglas DEBEN coincidir con los valores del juego (index.html):
// velocidad de cada nivel y los segundos en los que cambia de nivel.
// Si algún día cambias la dificultad del juego, actualiza también esto.

const LEVELS = [
  { until: 60,  speed: 200 },  // Nivel 1: Fácil
  { until: 120, speed: 320 },  // Nivel 2: Medio
  { until: 180, speed: 420 },  // Nivel 3: Difícil
  { until: 240, speed: 520 },  // Nivel 4: Infierno
  { until: 300, speed: 680 },  // Nivel 5: Dios
];

const TOTAL_TIME = 300; // 5 minutos, tiempo para llegar a la meta

// Calcula la distancia MÁXIMA que un jugador pudo haber recorrido
// honestamente en "elapsedSeconds" segundos, sumando la velocidad de
// cada tramo de nivel que alcanzó a jugar.
// (En el juego, distancia += velocidad * dt * 0.05, así que aplicamos
// el mismo factor 0.05 aquí para que las unidades coincidan.)
function maxPlausibleDistance(elapsedSeconds) {
  const FACTOR = 0.05;
  let distance = 0;
  let prevBoundary = 0;
  for (const lvl of LEVELS) {
    const segmentEnd = Math.min(elapsedSeconds, lvl.until);
    if (segmentEnd > prevBoundary) {
      const segmentTime = segmentEnd - prevBoundary;
      distance += segmentTime * lvl.speed * FACTOR;
    }
    prevBoundary = lvl.until;
    if (elapsedSeconds <= lvl.until) break;
  }
  // Margen de tolerancia del 15% por variaciones normales de framerate
  // en distintos celulares (no es hacking, es que unos celulares
  // renderizan un poco más rápido/lento que otros).
  return distance * 1.15;
}

// Verifica si el resultado que envía el jugador es físicamente posible.
// Devuelve { valid: true } o { valid: false, reason: '...' }
function validateResult({ elapsedSeconds, distance, reachedGoal }) {
  if (typeof elapsedSeconds !== 'number' || typeof distance !== 'number') {
    return { valid: false, reason: 'datos_invalidos' };
  }
  if (elapsedSeconds < 0 || elapsedSeconds > TOTAL_TIME + 2) {
    return { valid: false, reason: 'tiempo_invalido' };
  }
  if (distance < 0) {
    return { valid: false, reason: 'distancia_invalida' };
  }
  if (reachedGoal && elapsedSeconds < TOTAL_TIME - 2) {
    // Dice que llegó a la meta pero no jugó los 5 minutos completos
    return { valid: false, reason: 'meta_sin_tiempo_completo' };
  }

  const maxDist = maxPlausibleDistance(elapsedSeconds);
  if (distance > maxDist) {
    return { valid: false, reason: 'distancia_imposible', maxDist, distance };
  }

  return { valid: true };
}

module.exports = { validateResult, maxPlausibleDistance, TOTAL_TIME, LEVELS };

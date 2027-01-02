# CANCHA AI — Diagnóstico de predicciones históricas

Fecha: 2027-01-02
Modelo evaluado: cancha-poisson-v1
Fuente: public.cancha_prediction_snapshots
Tipo de análisis: diagnóstico retrospectivo inicial; NO equivale a backtesting walk-forward independiente.

## Integridad temporal y etiquetas

- Total de snapshots: 264.
- Todos se capturaron antes del kickoff (captured_at < kickoff_at).
- Liquidados: 218, con actual_payload no vacío y settled_at.
- Pendientes: 46, con actual_payload = {}.
- Competiciones con predicciones liquidadas: Premier League (68), LaLiga (52), Serie A (50), Bundesliga (44), Champions League (4).

## Métricas agregadas sobre 218 partidos liquidados

| Mercado | Brier del modelo | Brier de referencia por tasa base global |
|---|---:|---:|
| 1X2 (promedio multicategoría / 3) | 0,2029 | aprox. 0,2158 |
| Más de 1,5 goles | 0,1345 | aprox. 0,1285 |
| Más de 2,5 goles | 0,2268 | aprox. 0,2336 |
| Ambos marcan | 0,2424 | aprox. 0,2447 |

El modelo acertó el signo 1X2 más probable en 114 de 218 partidos (52,3%).

## Interpretación prudente

- La señal 1X2 del modelo actual parece mejor que la referencia global simple en esta muestra.
- Más de 2,5 y BTTS muestran una mejora pequeña frente a la referencia global; no debe interpretarse como ventaja demostrada.
- Más de 1,5 muestra Brier ligeramente peor que la tasa base. Conviene revisar su calibración y tendencia a sobreestimar.
- Champions League solo tiene cuatro predicciones liquidadas: muestra insuficiente para sacar conclusiones.
- Los resultados varían por competición. No se debe aplicar una conclusión global a todas las ligas.

## Limitaciones importantes

1. Esta evaluación usa snapshots históricos del modelo actual, no una simulación de entrenamiento cronológico. No demuestra que un nuevo modelo generalice.
2. La referencia de tasa base se calcula sobre la misma muestra evaluada; sirve como control descriptivo, no como baseline de producción.
3. Los snapshots no cubren todas las competiciones ni todos los mercados avanzados.
4. Antes de decidir qué modelo gana, el nuevo pipeline debe reproducir los cortes temporales y generar predicciones fuera de muestra por jornada.

## Decisión de proyecto

Conservar cancha-poisson-v1 como referencia. No sustituirlo ni desplegar otro modelo todavía. El primer modelo nuevo deberá superar, por competición y mercado, la evaluación walk-forward con Brier/log loss y calibración, sin reducir artificialmente la cobertura.

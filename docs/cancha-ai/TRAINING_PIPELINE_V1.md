# CANCHA AI — Pipeline de entrenamiento v1

Fecha: 2027-01-02  
Rama: `feat/cancha-ai-model-20270102`  
Estado: código de entrenamiento implementado; ejecución real y revisión de métricas pendientes.

## Ejecución

El workflow `.github/workflows/cancha-ai-export.yml`:
1. Lee el histórico de Supabase con la clave secreta de GitHub Actions.
2. Añade en memoria únicamente las temporadas antiguas de football-data.co.uk que faltan en Supabase.
3. Construye el dataset prepartido sin usar resultados del mismo día.
4. Instala dependencias ML fijadas en `scripts/cancha_ai/requirements-cancha-ai.txt`.
5. Construye el dataset de jugadores desde `open_matchday_player_match_stats`, sin registros sin minutos jugados ni estadísticas vacías.\n6. Ejecuta `scripts/cancha_ai/train_models.py` y `scripts/cancha_ai/train_player_models.py`.
6. Publica métricas agregadas y los modelos serializados como artefacto privado de GitHub Actions durante 30 días.
7. Elimina el CSV de partidos del runner al terminar.

El workflow queda programado a las 00:30 UTC, después de la sincronización nocturna que está programada a las 23:15 UTC. También admite ejecución manual.

## Modelos y separación

Cada competición se procesa de forma independiente. No se combinan muestras de distintas ligas.

- Regresión logística regularizada: 1X2, over 1.5, over 2.5 y BTTS.
- PoissonRegressor: goles local/visitante, tiros, tiros a puerta, córners, amarillas, rojas y faltas por equipo.\n- Modelos de jugador separados por competición: goles, asistencias, tiros, tiros a puerta, faltas, amarillas y rojas.
- Referencia de mercados probabilísticos: frecuencia expansiva calculada exclusivamente con el tramo de entrenamiento.
- Referencia de conteos: media del objetivo en el tramo de entrenamiento.

## Walk-forward

- Orden cronológico por fecha.
- Primer 60% de fechas como historia inicial.
- Tres bloques de prueba consecutivos y no solapados con entrenamiento.
- Cada fold entrena solo con fechas estrictamente anteriores al inicio del bloque.
- Todos los partidos de un mismo día quedan en el mismo bloque.
- Mínimos iniciales: 500 filas etiquetadas para entrenamiento y 100 para prueba por fold.
- No se entrena ni evalúa una competición que no alcance los mínimos.

## Adopción y abstención

Para mercados probabilísticos, `adopt_candidate` solo es verdadero cuando el candidato mejora al baseline tanto en Brier como en log loss agregado fuera de muestra y existe un modelo final entrenable. Para objetivos de conteo se publican MAE y Poisson deviance para revisión; no se marca automáticamente un ganador.

Una mejora experimental no sustituye CANCHA Poisson v1 ni modifica la web o Telegram. La adopción requiere revisión de folds, estabilidad, cobertura y calibración.

## Modelos de jugador\n\n- Histórico actual: 38.969 filas, temporada 2026, nueve IDs de competición; el detalle de cobertura se audita en cada ejecución.\n- Se construyen medias históricas por jugador con ventanas de 3, 5 y 10 apariciones anteriores.\n- Se exige un mínimo de 3 apariciones previas para entrar en evaluación/entrenamiento.\n- Solo se incluyen apariciones con minutos jugados mayores que cero y al menos una etiqueta estadística no nula; un cero real se conserva como valor válido.\n- Las predicciones son condicionales a que el jugador participe. No se deben mostrar como recomendación prepartido si no está confirmada su disponibilidad/convocatoria.\n- Los modelos de jugador usan regresión Poisson y validación temporal por competición, con MAE y Poisson deviance frente a la media de entrenamiento.\n\n## Límites conocidos

- Los alias existentes se usan por competición y el resto de equipos se identifica por nombre normalizado exacto. No se aplica fuzzy matching ni se fusionan clubes por similitud.
- Los nombres no mapeados quedan pendientes de una tabla de equivalencias revisada; no se inventan identidades.
- Champions League (90 partidos) y Nations League (52) no alcanzan el umbral inicial de entrenamiento.
- El histórico de jugadores disponible cubre solo la temporada 2026; no equivale a varias temporadas. Las predicciones se consideran experimentales y condicionales a la participación.
- No hay escrituras en Supabase, no hay despliegue y no se cambia el modelo actualmente servido.

## Salidas

- `walk_forward_metrics.json`: métricas por competición, mercado y fold.
- `cancha_ai_models.joblib`: pipelines finales entrenados sobre las filas históricas etiquetadas, para su posterior evaluación e integración controlada.

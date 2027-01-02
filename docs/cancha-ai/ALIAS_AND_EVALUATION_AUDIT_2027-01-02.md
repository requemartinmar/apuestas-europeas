# CANCHA AI — Auditoría de identidad y evaluación

Fecha: 2027-01-02

## Identidad de equipos

- La clave de identidad se mantiene dentro de cada competición; no se reutilizan alias entre ligas.
- Tanto los nombres de `equipo_alias.hist_team` como los nombres de los partidos pasan por la misma normalización y la misma tabla de equivalencias manuales exactas.
- Las equivalencias manuales no usan similitud difusa.
- Si dos filas de `equipo_alias` producen la misma clave canónica pero apuntan a distintos `equipo_id`, esa clave se marca como ambigua y no se asigna a ninguno. Para evitar una unión falsa, se conserva el nombre normalizado de origen.
- El manifiesto distingue equipos asociados a un `equipo_id`, equipos canonicalizados sin ID y conflictos ambiguos. No debe interpretarse una coincidencia por nombre como un ID de equipo confirmado.
- Champions League y Nations League siguen separadas de las ligas nacionales. La ausencia de alias de una competición no se resuelve tomando alias de otra.

## Evaluación de modelos

- Mercados de resultado y binarios: Brier, log loss y ECE de la clase más probable, frente a baseline de tasa base calculado con el conjunto de entrenamiento de cada pliegue.
- Variables de conteo de equipos: MAE y devianza Poisson agregadas frente al baseline de media de entrenamiento de cada pliegue.
- Modelos de jugadores: MAE y devianza Poisson agregadas frente al baseline de media de entrenamiento de cada pliegue.
- Los informes agregados se calculan sobre las mismas filas out-of-sample de cada modelo y su baseline.
- Ningún modelo se adopta automáticamente por superar un baseline. La adopción sigue bloqueada hasta contrastar con CANCHA Poisson v1, revisar calibración y comprobar estabilidad en más ventanas temporales.

## Límites conocidos

- La comparación directa contra CANCHA Poisson v1 requiere unir snapshots asentados con partidos de evaluación por competición, fecha y equipos. No se considera completada hasta que el solapamiento y las métricas se validen.
- Champions League y Nations League no tienen suficiente histórico para entrenar modelos de equipo con los mínimos actuales.
- Los datos de jugadores disponibles cubren 2026/27 y requieren más temporadas y ventanas de evaluación antes de habilitar predicciones de producción.
- Este pipeline es de exportación y entrenamiento de solo lectura respecto a Supabase. Los CSV de partidos se eliminan del runner y no se suben al artefacto.


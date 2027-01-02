# CANCHA AI — Proyecto de predicción deportiva

CANCHA AI será una capa de aprendizaje automático sobre los datos existentes de Bot Quant/CANCHA. No sustituye a CANCHA ni modifica sus predicciones actuales hasta que los nuevos modelos demuestren rendimiento fuera de muestra.

## Objetivo
Aprender de cada jornada usando datos disponibles antes de cada partido, predecir mercados concretos, liquidar las predicciones con resultados reales y medir el rendimiento para mejorar de forma controlada.

> Esto no entrena ni modifica los pesos de ChatGPT. Construye modelos de machine learning propios del proyecto, entrenados con los datos de CANCHA.

## Principios no negociables
- Uso personal, fuentes gratuitas y alojamiento gratuito.
- No usar FootyStats, no implementar surebets y no incluir DAZN Bet.
- No inventar estadísticas ni rellenar nulos con cero.
- Separar competiciones y mercados; no mezclar ligas en las etiquetas o probabilidades.
- Respetar el tiempo: ninguna característica puede incorporar información posterior al kickoff.
- Guardar cada versión de modelo y sus métricas; conservar las predicciones anteriores para auditar el rendimiento.
- Sin cambios en producción, despliegues ni merge sin autorización explícita.

## Fases

### Fase 1 — Auditoría
Inventario de datos, cobertura por competición/temporada/mercado, calidad, duplicados, timestamps y snapshots. Resultado: `DATA_AUDIT_2027-01-02.md`.

### Fase 2 — Dataset de entrenamiento
Dataset reproducible con una fila por partido/mercado:
- Identidad: partido, competición, temporada, fecha de corte.
- Features: forma reciente, local/visitante, ataque/defensa, goles, tiros, SOT, córners, tarjetas, descanso y fuerza de rivales.
- Features de jugadores: minutos, titularidad confirmada, tiros, SOT, faltas y tarjetas, únicamente con datos disponibles antes del partido.
- Labels: marcador, 1X2, over 1.5/2.5, BTTS y, donde haya datos, estadísticas de equipo y jugador.

### Fase 3 — Primer modelo
Empezar con modelos interpretables y baselines:
- Goles: Poisson (y Dixon-Coles si la muestra y validación lo justifican).
- 1X2: regresión logística multinomial.
- Over 1.5, Over 2.5 y BTTS: modelos binarios calibrados.
- Comparación posterior con Gradient Boosting, sin asumir que una técnica más compleja es mejor.

### Fase 4 — Estadísticas de equipo
Modelos separados para tiros, tiros a puerta, córners y tarjetas; distribución de conteo o regresión apropiada a cada mercado. Entrenar solo donde haya cobertura suficiente.

### Fase 5 — Jugadores
Modelos por jugador/mercado con exposición de minutos, rol, titularidad, rival y forma. No publicar una sugerencia individual sin historial suficiente y probabilidad calibrada.

### Fase 6 — Aprendizaje por jornada
Tras cada jornada: importar resultados oficiales, validar datos, liquidar predicciones, recalcular dataset, entrenar candidato, ejecutar backtesting temporal y registrar métricas. El candidato solo pasa a producción si mejora el baseline.

### Fase 7 — CANCHA web y Telegram
Mostrar selección sugerida, probabilidad, rango de incertidumbre/confianza, tamaño de muestra, tendencia histórica, razones principales y datos ausentes. Si no hay evidencia suficiente, mostrar “sin predicción validada”.

## Arquitectura inicial
- Datos fuente: Supabase existente.
- Preparación y entrenamiento: Python + scikit-learn en un flujo gratuito (GitHub Actions para trabajos programados, sujeto a límites del plan).
- Registro: tablas versionadas en Supabase, con RLS y permisos mínimos.
- Inferencia: artefactos versionados y/o parámetros ligeros servidos por backend seguro; nunca exponer claves secretas en el navegador.
- Interfaz: CANCHA actual y bot Telegram, después de validación.

## Validación
- Walk-forward temporal por jornadas/temporadas.
- Métricas probabilísticas: Brier score, log loss y curvas de calibración.
- Métricas de resultado: accuracy y matriz de confusión, sin usarlas como único criterio.
- Mercados: precisión, recall, cobertura y rendimiento por bandas de probabilidad; si se evalúan cuotas, CLV y ROI con cautela y cuotas verificadas.
- Comparación contra baseline simple y tasa base de la competición.

## Estado
- [x] Auditoría inicial de tablas y cobertura.
- [x] Rama aislada creada.
- [ ] Auditoría profunda de snapshots, jugadores y duplicados.
- [ ] Dataset sin leakage.
- [ ] Backtesting base.
- [ ] Modelos candidatos.
- [ ] Automatización.
- [ ] Integración web/Telegram.


## Evaluación de modelos

Consulta [MODEL_EVALUATION_V1.md](./MODEL_EVALUATION_V1.md) para el protocolo de Poisson, regresión logística, Gradient Boosting, validación walk-forward, métricas y reglas de adopción.

La primera exportación real se ejecuta siguiendo [RUN_DATASET_EXPORT.md](./RUN_DATASET_EXPORT.md).

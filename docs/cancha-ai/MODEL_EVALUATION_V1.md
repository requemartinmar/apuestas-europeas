# CANCHA AI — Protocolo de evaluación y primer modelo

Fecha: 2027-01-02
Estado: motor implementado en rama de desarrollo; primera ejecución de entrenamiento pendiente.

## 1. Objetivo de la primera versión

Entrenar y evaluar por separado, dentro de cada competición:
- Goles local y visitante.
- Resultado 1X2.
- Más de 1,5 goles.
- Más de 2,5 goles.
- Ambos marcan.

No se mezclan las competiciones para entrenar un mismo modelo. Se permite usar temporadas anteriores de esa misma competición.

## 2. Modelos candidatos

### Referencias obligatorias
1. Tasa base expansiva: frecuencia observada solo en el conjunto de entrenamiento anterior a cada corte.
2. CANCHA Poisson v1: predicciones históricas capturadas antes del kickoff, cuando exista snapshot comparable.

### Candidatos nuevos
- PoissonRegressor para goles esperados del local y visitante. A partir de sus distribuciones se derivan probabilidades de marcador, 1X2, over y BTTS.
- Regresión logística regularizada para 1X2 y mercados binarios.
- HistGradientBoostingClassifier para detectar relaciones no lineales, solo si el tamaño y cobertura de la competición lo permiten.

La primera selección se hará por competición y mercado; no habrá un único ganador global.

## 3. Variables permitidas

Solo columnas de características generadas antes del partido:
- Forma reciente de 5, 10 y 12 encuentros.
- Rendimiento en casa/fuera.
- Goles a favor y en contra.
- Tiros, tiros a puerta, córners y tarjetas, con su propio contador de cobertura.
- Descanso desde el último partido.
- Tamaño de muestra de cada variable.

Se excluyen identificadores, nombres, resultado, goles del partido objetivo, estadísticas finales, fuente de captura y cualquier campo label_*.

## 4. Validación walk-forward

- Ordenar por competición y fecha.
- Agrupar partidos por fecha: todos los encuentros del mismo día quedan en el mismo bloque.
- Para cada bloque de prueba, entrenar solo con fechas estrictamente anteriores al inicio del bloque.
- Usar ventanas de prueba mensuales cuando haya suficientes fechas; si no, ampliar el bloque sin mezclar el orden.
- Nunca usar partición aleatoria.
- Ningún partido de prueba ni sus resultados pueden entrar en el entrenamiento de su propio bloque.
- Guardar predicción, probabilidad, corte de entrenamiento, fold y versión del modelo para cada partido evaluado.

## 5. Métricas

### Probabilidades
- Brier score (multiclase para 1X2 y binario para mercados).
- Log loss.
- Curvas de calibración y error de calibración por intervalos.
- Cobertura: porcentaje de partidos para los que el modelo produce una predicción.

### Goles
- MAE de goles esperados local/visitante.
- Poisson deviance.
- Brier/log loss de los mercados derivados.

### Acierto de clasificación
- Accuracy 1X2 y balanced accuracy como métricas secundarias; nunca sustituyen la calidad probabilística.

## 6. Reglas de adopción

Un modelo candidato no sustituye al actual por una sola buena jornada:
- Debe superar la tasa base expansiva y competir con CANCHA Poisson v1 en datos fuera de muestra.
- La mejora debe repetirse en varios bloques temporales, no concentrarse en una única racha.
- Debe mantener una cobertura comparable y una calibración aceptable.
- Si la muestra es pequeña, el modelo se etiqueta como experimental y CANCHA conserva el modelo actual.
- La selección se realiza por competición y mercado. Puede haber modelos diferentes para 1X2, goles y estadísticas.
- Las métricas, muestras y limitaciones se guardan junto a cada versión entrenada.

## 7. Incertidumbre y abstención

No se traducirá directamente una probabilidad alta en una apuesta recomendada. La interfaz mostrará:
- Probabilidad estimada y modelo.
- Número de partidos de entrenamiento y evaluación.
- Métricas fuera de muestra.
- Calibración y nivel de evidencia.
- Motivo de abstención cuando falten datos o la calibración sea deficiente.

## 8. Estado

- [x] Definido el protocolo de modelos y métricas.
- [x] Definida la validación cronológica sin leakage.
- [ ] Generar y auditar dataset real.
- [x] Implementar entrenamiento y evaluación walk-forward.
- [ ] Comparar modelos por competición/mercado.
- [ ] Ejecutar entrenamiento real y revisar métricas antes de registrar una versión experimental.

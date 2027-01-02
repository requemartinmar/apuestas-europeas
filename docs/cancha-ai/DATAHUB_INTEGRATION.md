# Integración DataHub / football-datasets

## Objetivo y procedencia
Usar el repositorio https://github.com/datasets/football-datasets como fuente histórica complementaria. Los CSV se publican por temporada y proceden de football-data.co.uk; DataHub y football-data.co.uk son una misma cadena de suministro, no dos fuentes independientes.

Ligas: Premier League (E0), LaLiga (SP1), Serie A (I1), Bundesliga (D1) y Ligue 1 (F1). Los campos disponibles habitualmente incluyen resultado, goles al descanso, tiros, tiros a puerta, faltas, córneres y tarjetas. No hay goleadores, estadísticas individuales ni xG.

## Ejecución local
Python 3.11+. Para comparar con Supabase, define SUPABASE_SERVICE_ROLE_KEY en el entorno. La clave no debe guardarse en el repositorio ni imprimirse.

PowerShell:
~~~powershell
$env:SUPABASE_SERVICE_ROLE_KEY = "TU_CLAVE"
python scripts/cancha_ai/import_datahub.py
~~~

Solo descargar y normalizar, sin comparar:
~~~powershell
python scripts/cancha_ai/import_datahub.py --no-supabase
~~~

## Salidas
- artifacts/cancha-datahub/datahub_matches_normalized.csv
- artifacts/cancha-datahub/datahub_audit_report.json

El informe incluye inventario por temporada, cobertura estadística, fechas, coincidencias con Supabase, candidatos solo en DataHub, partidos solo en Supabase, discrepancias de marcador, diferencias de estadísticas y duplicados. Los conflictos se reportan, nunca se resuelven automáticamente.

## Seguridad y reglas
1. El importador es estrictamente de lectura. No contiene POST/PATCH/DELETE ni inserciones en Supabase.
2. No reemplaza registros ni fusiona duplicados automáticamente.
3. Los partidos futuros o sin marcador final se excluyen.
4. Los valores ausentes permanecen nulos, nunca se convierten en cero.
5. Cada competición y temporada se conserva separada.
6. Revisar licencia y atribución antes de redistribuir los datos.
7. Las diferencias de nombres que no tengan alias exacto quedan sin resolver; no se hacen fusiones aproximadas.

## Limitaciones
- La cobertura cambia según temporada y competición.
- El corte de partidos del mismo día sigue la regla conservadora de DATASET_SPEC_V1.md.
- No aporta datos de jugadores ni eventos individuales.

## Estado
- [x] Inventario remoto de cinco ligas (34 CSV por liga en el árbol inspeccionado).
- [x] Importador de solo lectura y normalización.
- [x] Comparación contra Supabase.
- [x] Pruebas unitarias.
- [ ] Ejecutar auditoría real con el secreto de GitHub Actions.
- [ ] Revisar el informe antes de decidir cualquier importación posterior.

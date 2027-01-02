# Ejecutar la primera exportación real de CANCHA AI

El workflow está en `.github/workflows/cancha-ai-export.yml` y solo se ejecuta manualmente.

## Opción A — GitHub Actions

1. En GitHub, abre el repositorio y entra en **Settings → Secrets and variables → Actions**.
2. Si no existe, crea un Repository secret llamado `SUPABASE_SERVICE_ROLE_KEY` con la clave service_role del proyecto Supabase.
3. No pegues la clave en el chat, en el código ni en un archivo del repositorio.
4. Abre **Actions → CANCHA AI historical dataset export → Run workflow**.
5. Selecciona la rama `feat/cancha-ai-model-20270102` y ejecuta.

El workflow:
- Lee `historical_matches` y `equipo_alias`.
- Genera el CSV solo dentro del runner temporal.
- Publica únicamente el manifiesto y el informe agregado de calidad durante 7 días.
- Nunca sube el CSV partido a partido como artefacto.
- Borra el CSV del runner al terminar.

El repositorio es público: el secreto queda cifrado en GitHub Actions, pero solo debe permitirse que código de confianza se ejecute en workflows que lo utilicen.

## Opción B — Ejecución local en Windows PowerShell

Desde la carpeta del repositorio y con Python 3.11 instalado:

```powershell
$env:SUPABASE_URL = "https://ieqwkcznmbvewtavbpbn.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = Read-Host "Introduce la clave service_role de Supabase"
$env:CANCHA_AI_OUTPUT_DIR = "artifacts/cancha-ai"
python .\scripts\cancha_ai\build_dataset.py
Remove-Item Env:\SUPABASE_SERVICE_ROLE_KEY
```

La clave se introduce de forma interactiva y no se guarda en el repositorio. Mantén el CSV local y no lo subas a GitHub.

## Qué revisar antes de entrenar

- Número de filas válidas y descartadas.
- Duplicados y colisiones conflictivas.
- Cobertura de alias por competición.
- Nulos por característica y etiqueta.
- Muestra de cada métrica y mercado.
- Que cada variable prepartido use solo resultados anteriores al día del partido.

No se inicia el entrenamiento hasta revisar el informe real.

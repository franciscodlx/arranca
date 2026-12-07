# 0003 · SQLite embebido con repositorios síncronos

- Estado: aceptada · 2026-12-07

## Contexto

Es una demo de hackatón que se despliega en un homelab. Necesitamos transacciones reales para la
idempotencia (ADR 0002) sin operar un servidor de base de datos.

## Decisión

Usamos SQLite con **better-sqlite3**. Su API es síncrona, así que la unidad de trabajo es un
`db.transaction(fn).immediate()` real. Por eso los puertos de repositorio son síncronos. Las
migraciones van versionadas con `PRAGMA user_version`, y la base corre en modo WAL con
`foreign_keys`.

Fijamos **better-sqlite3 12.4.1**: con Node 22.12 en macOS, las versiones 13.1.1 y 13.2.0
(compiladas desde fuente) truenan con SIGSEGV al abrir cualquier base.

## Consecuencias

- Una sola réplica escribe. Es suficiente para el caso; el volumen del homelab guarda el archivo.
- Migrar a Postgres implicaría volver asíncronos los puertos y la unidad de trabajo. El dominio y los casos de uso casi no cambian.

# Gastos AI — PRD (MVP)

## Visión
App móvil nativa (Expo) en modo oscuro que registra gastos automáticamente leyendo capturas de pantalla con IA (OpenAI gpt-4o-mini Vision) y los almacena en Supabase.

## Identidad visual
- Modo oscuro (#050505 fondo, #0F0F13 superficies)
- Acento principal: púrpura moderno #8B5CF6 (botones, FAB, iconos)
- Acento de dinero: verde neón #39FF14 (montos, indicadores positivos)
- Tipografía: system (Outfit/Manrope vibe), negritas para énfasis

## Pantallas
1. **Dashboard (`/`)**
   - Header con saludo + botón ajustes.
   - Card de presupuesto: gastado vs límite, barra de progreso con gradiente dinámico (verde → amarillo → rojo según %).
   - Lista de gastos recientes (comercio, categoría, monto verde, fecha).
   - FAB púrpura con `+` (esquina inferior derecha) → abre galería.
   - Pull-to-refresh y empty state.

2. **Procesamiento (`/processing`)**
   - Animación pulsante con anillo giratorio púrpura.
   - Texto "La IA está leyendo tu captura..."
   - Al éxito: muestra resumen del gasto y vuelve al dashboard.
   - Al error: mensaje + botón "Volver al Dashboard".

3. **Ajustes (`/settings`)** (modal)
   - Editar presupuesto mensual (default $500).

## Backend (FastAPI + MongoDB + Supabase)
- `GET /api/` — health.
- `GET /api/budget` — devuelve `monthly_budget` (Mongo).
- `POST /api/budget` — actualiza presupuesto.
- `GET /api/gastos` — lista gastos desde Supabase (`order=fecha.desc,created_at.desc`).
- `GET /api/summary` — devuelve `{spent, monthly_budget, percentage, month}` para el mes actual.
- `POST /api/process-receipt` — recibe `{image_base64}`, llama a gpt-4o-mini Vision con prompt JSON estricto, normaliza salida (monto, comercio, categoría enum, fecha YYYY-MM-DD), inserta en Supabase y retorna `{extracted, saved}`.

## Integraciones
- **OpenAI gpt-4o-mini Vision** vía `emergentintegrations` + Emergent Universal Key (`EMERGENT_LLM_KEY`).
- **Supabase**: tabla `gastos(monto, comercio, categoria, fecha, created_at)`. RLS deshabilitado para MVP.

## Permisos del dispositivo
- iOS: `NSPhotoLibraryUsageDescription` configurado en `app.json`.
- Android: `READ_MEDIA_IMAGES`, `READ_EXTERNAL_STORAGE`.
- Flujo contextual: pedir permiso al tocar FAB; si denegado, mostrar opción de reintento.

## Testing
- 8/8 tests backend (pytest, JUnit XML).
- E2E validado: imagen → OpenAI → Supabase → lista actualizada.

## Próximos pasos sugeridos (futuras iteraciones)
- Filtros por categoría y rango de fechas.
- Gráficos mensuales (donut + barras semanales).
- Editar/eliminar gastos.
- Notificaciones cuando se acerque al límite (80%, 100%).
- Multi-usuario con Auth + RLS por user_id.
- Exportar CSV / PDF.

## Smart business enhancement
Para una versión Pro / monetización: ofrecer **suscripción mensual** con análisis avanzado por IA (recomendaciones de ahorro, predicción de gasto fin de mes), categorías personalizadas ilimitadas, sincronización multi-dispositivo y exportación contable. Free tier: 30 escaneos/mes; Pro: ilimitado + análisis IA.
